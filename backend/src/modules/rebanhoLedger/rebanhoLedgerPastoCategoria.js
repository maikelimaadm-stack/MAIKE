/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-397) — os CAMINHOS DE ESCRITA do modelo `pasto_categoria`.
 *
 * Contrato (desenho: docs/engineering/REBANHO-ETAPA3A-DESENHO.md, seção 2). Cada função existente do ledger ganhou UMA
 * linha `if (ehPastoCategoria(ativacao)) return <funcao>PastoCategoria(...)`; o caminho `por_origem` não muda. Aqui
 * fica o par de cada uma, com a MESMA assinatura da função que substitui mais a `ativacao` já lida (quando quem
 * despacha já a tem) e a MESMA forma de resposta (o mapa e os formulários não mudam).
 *
 * Regras comuns a todos os caminhos:
 *  - travas: área (ordem de id) → posição (ordem de id), como hoje;
 *  - toda posição tocada é um GRUPO (`rebanhoLedgerGrupo.posicaoDoGrupo`); posição antiga recebida do cliente →
 *    `rebanhoLedgerOrigem.exigirPosicoesDoModelo` (409 REBANHO_POSICAO_MIGRADA);
 *  - todo evento leva `dados.modelo = 'pasto_categoria'` e `dados.origens` ([{posicao_id, origem_id, delta}]);
 *  - toda partida leva `origem_id` (`inserirPartidasComOrigem`); saída sem origem escolhida = proporcional na data do
 *    fato (`saldosPorOrigemNaData` + `repartirSaida`);
 *  - fechamento: `validarEReprojetarPorOrigem` (409 REBANHO_SALDO_ORIGEM_NEGATIVO) e
 *    `verificarDependenciasTemporaisModeloNovo`;
 *  - ponte de histórico (`criarPonteMovimentacao`): `lote_ids` = posições + origens tocadas;
 *  - nada escreve em `Lote`, salvo a origem NASCIMENTO (`rebanhoLedgerOrigemNascimento.criarOrigemNascimento`).
 *
 * Etapa 3A, pacote WP-0: só o contrato. Os corpos são do pacote WP-B (motor) — até lá cada caminho responde 500
 * (nenhuma fazenda está no modelo novo: a ativação fica desligada pela trava REBANHO_MODELO_NOVO_ATIVACAO).
 */

import { AppError } from '../../shared/errors/AppError.js';

/**
 * Erro dos caminhos ainda sem corpo (recebe os argumentos do caminho só para registrar quantos vieram).
 * @param {string} nome
 * @param {...unknown} argumentos
 */
const naoImplementado = (nome, ...argumentos) =>
  new AppError('INTERNAL_ERROR', `modelo pasto × categoria: ${nome} ainda não implementado (etapa 3A)`, { details: { caminho: nome, argumentos: argumentos.length } });

/**
 * @typedef {import('@prisma/client').Prisma.TransactionClient | any} Tx
 * @typedef {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} Contexto
 * @typedef {{ id: string, empresa_id: string, modo: string, data_corte: Date, modelo: string|null }} Ativacao
 */

// ─── Entrada (cadastro da entrada de animais) ──────────────────────────────

/**
 * ENTRADA — par de `registrarEntradaSeAtivo` (rebanhoLedgerService). Uma posição de GRUPO por linha da entrada (na
 * área de entrada), partida `+cabeças` com `origem_id = lote.id`, peso da linha ponderado com o que o grupo já tinha
 * na data (peso desconhecido contamina: `pesoDerivado`/`combinarPesos`), todas as linhas no MESMO evento ENTRADA
 * (`operation_id = entrada-<lote.id>`, `dados.lote_id`, `dados.modelo`, `dados.origens`).
 * @param {Tx} tx
 * @param {Contexto} contexto
 * @param {any} lote o Lote recém-gravado, com `linhas` (EntradaAnimaisLinha) quando houver
 * @param {Ativacao} ativacao
 * @returns {Promise<{evento_id: string, posicao_id: string, posicao_ids: string[]}|null>} mesma resposta de hoje
 */
export const registrarEntradaPastoCategoria = async (tx, contexto, lote, ativacao) => {
  throw naoImplementado('registrarEntradaPastoCategoria', tx, contexto, lote, ativacao);
};

/**
 * EXCLUSÃO DE ENTRADA — par de `cancelarEntradaParaExclusao`. Busca as partidas por `origem_id = lote.id` (não por
 * `lote_entrada_id`): só sai se TODAS as partidas ativas dessa origem são do evento ENTRADA próprio e nenhum fato
 * posterior toca os grupos; então desativa partidas e pesos do evento, reprojeta e cancela o evento.
 * @param {Tx} tx
 * @param {Contexto} contexto
 * @param {any} lote
 * @param {Ativacao} ativacao
 * @returns {Promise<{ativo: true, posicoes: number}>}
 */
export const cancelarEntradaParaExclusaoPastoCategoria = async (tx, contexto, lote, ativacao) => {
  throw naoImplementado('cancelarEntradaParaExclusaoPastoCategoria', tx, contexto, lote, ativacao);
};

// ─── Transferência ─────────────────────────────────────────────────────────

/**
 * TRANSFERÊNCIA — par de `executarTransferencia` (entrada já normalizada por `lerEntradaTransferencia`). Em cada
 * item, o proporcional na FONTE (saldo por origem na data); o destino é o MESMO grupo (`moldeDoGrupo`) na área de
 * destino, com as MESMAS origens (partidas −q/+q por origem). Peso derivado por destino como hoje
 * (`registrarPesosDerivados`). Resposta igual à de hoje (`evento`, `movimentacao`, `posicoes`, `lotes`).
 * @param {Tx} tx
 * @param {Contexto} contexto
 * @param {{operationKey: string, empresaId: string, areaDestinoId: string, data: string, dia: string, itens: Array<{posicao_id: string, quantidade: number}>, observacoes: string|null}} e
 * @param {Ativacao} ativacao
 * @returns {Promise<{httpStatus: number, body: Record<string, unknown>}>}
 */
export const executarTransferenciaPastoCategoria = async (tx, contexto, e, ativacao) => {
  throw naoImplementado('executarTransferenciaPastoCategoria', tx, contexto, e, ativacao);
};

// ─── Morte / Abate ─────────────────────────────────────────────────────────

/**
 * MORTE/ABATE — par de `baixaNoLedger`. `deps.distribuirBaixa` entre os grupos da área como hoje; dentro de cada
 * grupo, o proporcional entre as origens (a origem escolhida pelo usuário é da etapa 4: REBANHO_ORIGEM_SEM_SALDO
 * reservado).
 * @param {Tx} tx
 * @param {Contexto} contexto
 * @param {any} e entrada normalizada da baixa (`lerEntradaBaixa`)
 * @param {{CATEGORIAS_OFICIAIS: Record<string,string>, distribuirBaixa: Function, POLITICA_ALOCACAO: string}} deps
 * @param {Ativacao} ativacao
 * @returns {Promise<{httpStatus: number, body: Record<string, unknown>}>}
 */
export const baixaPastoCategoria = async (tx, contexto, e, deps, ativacao) => {
  throw naoImplementado('baixaPastoCategoria', tx, contexto, e, deps, ativacao);
};

// ─── Nascimento, Pesagem, Mudança de categoria (o comando do rebanho) ──────

/**
 * @typedef {{CATEGORIAS_OFICIAIS: Record<string,string>, CATEGORIAS_MATERNAS: readonly string[], categoriaDoFilhote: Function, resolverCategoriaManejo: Function}} DepsRebanho
 */

/**
 * NASCIMENTO — a parte de `rebanhoNoLedger` com `e.tipo === 'Nascimento'`. Cria a origem NASCIMENTO
 * (`criarOrigemNascimento`, uma `Lote` escondida da lista de entradas, `nascimento_evento_id` = o evento) e põe os
 * filhotes no grupo (área, categoria do filhote, sexo, categoria de manejo, sem identificador) com essa origem;
 * `maes_posicao_ids` = os grupos de matrizes vivos na data.
 * @param {Tx} tx @param {Contexto} contexto @param {any} e @param {DepsRebanho} deps @param {Ativacao} ativacao
 * @returns {Promise<{httpStatus: number, body: Record<string, unknown>}>}
 */
export const nascimentoPastoCategoria = async (tx, contexto, e, deps, ativacao) => {
  throw naoImplementado('nascimentoPastoCategoria', tx, contexto, e, deps, ativacao);
};

/**
 * PESAGEM — a parte de `rebanhoNoLedger` com `e.tipo === 'Pesagem'`: por posição (o grupo), como hoje; `linhas[].lote_id`
 * é o id do grupo.
 * @param {Tx} tx @param {Contexto} contexto @param {any} e @param {DepsRebanho} deps @param {Ativacao} ativacao
 * @returns {Promise<{httpStatus: number, body: Record<string, unknown>}>}
 */
export const pesagemPastoCategoria = async (tx, contexto, e, deps, ativacao) => {
  throw naoImplementado('pesagemPastoCategoria', tx, contexto, e, deps, ativacao);
};

/**
 * MUDANÇA DE CATEGORIA — a parte de `rebanhoNoLedger` com `e.tipo === 'Mudança de Categoria'`. Proporcional entre as
 * origens da fonte; destino = o grupo novo (categoria e categoria de manejo novas) com o MESMO identificador e as
 * MESMAS origens. A ponte guarda as partes (`de_posicao_id`, `para_posicao_id`, origens).
 * @param {Tx} tx @param {Contexto} contexto @param {any} e @param {DepsRebanho} deps @param {Ativacao} ativacao
 * @returns {Promise<{httpStatus: number, body: Record<string, unknown>}>}
 */
export const mudancaCategoriaPastoCategoria = async (tx, contexto, e, deps, ativacao) => {
  throw naoImplementado('mudancaCategoriaPastoCategoria', tx, contexto, e, deps, ativacao);
};

/**
 * Par de `rebanhoNoLedger`: só escolhe o caminho pelo tipo (a guarda e a leitura da entrada já foram feitas pelo
 * comando do rebanho).
 * @param {Tx} tx @param {Contexto} contexto @param {any} e @param {DepsRebanho} deps @param {Ativacao} ativacao
 */
export const rebanhoPastoCategoria = (tx, contexto, e, deps, ativacao) => {
  if (e.tipo === 'Nascimento') return nascimentoPastoCategoria(tx, contexto, e, deps, ativacao);
  if (e.tipo === 'Pesagem') return pesagemPastoCategoria(tx, contexto, e, deps, ativacao);
  return mudancaCategoriaPastoCategoria(tx, contexto, e, deps, ativacao);
};

// ─── Junção ────────────────────────────────────────────────────────────────

/**
 * JUNÇÃO — par de `juncaoNoLedger` (sai na etapa 4). Grupo igual já é a mesma posição; entre identificadores
 * diferentes vira um movimento TOTAL por origem (todas as cabeças de cada origem da fonte, na data, vão para o
 * grupo principal com a mesma origem). Sem `linhagem` (a composição se lê das partidas).
 * @param {Tx} tx @param {Contexto} contexto @param {any} e @param {{SEXOS: readonly string[]}} deps @param {Ativacao} ativacao
 * @returns {Promise<{httpStatus: number, body: Record<string, unknown>}>}
 */
export const juncaoPastoCategoria = async (tx, contexto, e, deps, ativacao) => {
  throw naoImplementado('juncaoPastoCategoria', tx, contexto, e, deps, ativacao);
};

// ─── Correção de entrada ───────────────────────────────────────────────────

/**
 * Elegibilidade da CORREÇÃO DE ENTRADA — par de `avaliarNoLedger` (loteCorrecaoEntradaService). Elegível só se TODAS
 * as partidas da origem (`origem_id = lote.id`, ativas ou não) são do evento ENTRADA próprio e nada depois toca o
 * grupo; senão `{bloqueio}` com motivo `origem_com_movimento` (o comando responde LOTE_CORRECAO_ENTRADA_BLOQUEADA).
 * @param {Tx} tx
 * @param {string} clienteId
 * @param {any} lote
 * @param {Ativacao} ativacao
 * @returns {Promise<{bloqueio: {elegivel: boolean, motivo: string, detalhes: Record<string, unknown>}, fato?: undefined} | {fato: {posicao: any, evento: any, partida: any, pesos: any[]}, bloqueio?: undefined}>}
 */
export const avaliarCorrecaoEntradaPastoCategoria = async (tx, clienteId, lote, ativacao) => {
  throw naoImplementado('avaliarCorrecaoEntradaPastoCategoria', tx, clienteId, lote, ativacao);
};

/**
 * CORREÇÃO DE ENTRADA — par de `corrigirEntradaNoLedger` (mesmos parâmetros). Reescreve o MESMO fato: se a
 * classificação ou a área mudam, a partida passa para o grupo certo (`posicaoDoGrupo`) com a mesma origem; delta,
 * data e peso do evento como hoje; reprojeta pelos dois grupos (o antigo e o novo).
 * @param {Tx} tx
 * @param {Contexto} contexto
 * @param {{ clienteId: string, empresaId: string, loteId: string, ativacao: Ativacao, fato: any,
 *   novo: { quantidade: number, peso: number|null, dia: string, categoria: string|null, categoriaManejoId: string|null, sexo: string|null, areaId: string },
 *   categoriaManejoNome: string|null, operationKey: string, motivo: string }} p
 * @returns {Promise<{ evento_id: string, posicao_id: string }>}
 */
export const corrigirEntradaPastoCategoria = async (tx, contexto, p) => {
  throw naoImplementado('corrigirEntradaPastoCategoria', tx, contexto, p);
};

// ─── Cancelamento (e exclusão definitiva, que reverte por ele) ─────────────

/**
 * CANCELAMENTO — par de `cancelarMovimentoDoLedger` (mesmos parâmetros + a ativação). Pelo `evento_id`: as mesmas
 * guardas de hoje (recibo de origem, vínculos causais, nada depois — D-PROD-311), desativa partidas e pesos do
 * evento e valida POR ORIGEM (`validarEReprojetarPorOrigem`) + a guarda temporal do modelo novo. Evento antigo
 * (sem `dados.modelo`, anterior à ativação) segue as mesmas guardas sobre os grupos para onde as partidas foram.
 * A exclusão definitiva (`excluirMovimentoDoLedger`) reverte por aqui antes de apagar.
 * @param {Tx} tx
 * @param {Contexto} contexto
 * @param {any} mov o MovimentacaoMapa travado
 * @param {string} motivo
 * @param {string} operationKey
 * @param {Ativacao} ativacao
 * @returns {Promise<{efeitos: Array<Record<string, unknown>>, cancelamento: Record<string, unknown>}>}
 */
export const cancelarMovimentoPastoCategoria = async (tx, contexto, mov, motivo, operationKey, ativacao) => {
  throw naoImplementado('cancelarMovimentoPastoCategoria', tx, contexto, mov, motivo, operationKey, ativacao);
};

// ─── Editar informação ─────────────────────────────────────────────────────

/**
 * EDITAR INFORMAÇÃO — par de `editarInformacaoPosicao`, já dentro da transação dele (ativação lida, entrada
 * normalizada). Nome e cor do grupo mudam; mudar o identificador NORMALIZADO (sigla/nome) → 409
 * REBANHO_IDENTIFICADOR_POR_COMANDO (o comando do identificador é da etapa 4).
 * @param {Tx} tx
 * @param {Contexto} contexto
 * @param {string} posicaoId
 * @param {Record<string, string|null>} patch campos normalizados (`nome`, `identificador_nome`, `identificador_sigla`, `identificador_cor`)
 * @param {Ativacao} ativacao
 * @returns {Promise<{alterados: string[], posicao: Record<string, unknown>}>}
 */
export const editarInformacaoPastoCategoria = async (tx, contexto, posicaoId, patch, ativacao) => {
  throw naoImplementado('editarInformacaoPastoCategoria', tx, contexto, posicaoId, patch, ativacao);
};
