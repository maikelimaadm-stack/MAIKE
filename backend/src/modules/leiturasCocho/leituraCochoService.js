/**
 * Serviço da Leitura de cocho (D-PROD-205, etapa 3 da suplementação), tabela
 * física "LEITURACOCHO".
 *
 * Uma leitura registra o que se viu no cocho num dia:
 *  - escore: VAZIO | ADEQUADO | CHEIO (obrigatório; desde a fatia 5 o app manda o escore CALCULADO);
 *  - acesso: SAIU (fatia 5b, CONTRACT `20261209100000_leitura_cocho_acesso_contract`). O app novo não manda; o campo
 *    vindo de app antigo ou da fila do aparelho é ACEITO e IGNORADO (nada é gravado nem devolvido), e só entra no
 *    fingerprint da idempotência, como sempre entrou, para o reenvio de uma leitura antiga casar com o recibo dela;
 *  - estrutura: BOA | REPARO | QUEBRADA (padrão BOA);
 *  - observação livre (opcional).
 * NÃO movimenta estoque. Alimenta o farol do cocho no mapa.
 *
 * Regras:
 *  - tenant só de `auth_context` (R11); a fazenda (`empresa_id`) vem do corpo e
 *    precisa ser DESTE tenant (`exigirEmpresaDoTenant`: outra ou inexistente → 404);
 *  - o cocho (`ponto_suplementacao_id`) precisa existir neste tenant, ser DESTA
 *    fazenda e ser um COCHO (depósito não tem leitura) → senão 400 com
 *    `field`/`reason` (`ponto_inexistente`, `ponto_de_outra_fazenda`, `ponto_nao_e_cocho`);
 *  - `data_leitura` AAAA-MM-DD válida e não posterior a hoje no fuso da fazenda
 *    (sem fuso configurado, America/Sao_Paulo) → senão 400 (`data_invalida`, `data_futura`);
 *  - `registrado_por_nome` vem da conta autenticada (nome, ou o login), nunca do corpo;
 *  - exclusão física por id do tenant (a leitura não tem efeito em outro lugar);
 *  - D-PROD-296: com `operation_id`, a criação é idempotente (`OperacaoIdempotente`,
 *    tipo `leitura_cocho_criar`): o reenvio do app que ficou sem internet devolve
 *    a MESMA leitura, nunca uma segunda. Sem `operation_id` (versão antiga do
 *    app), cria como antes.
 *  - D-PROD-437 (fatia 1): cinco campos novos, todos opcionais (nulo = leitura
 *    antiga): `sobra_estimada_kg` e `sobra_esperada_kg` (número ≥ 0),
 *    `desvio_percentual` (número, pode ser negativo), `motivo_desvio` e
 *    `cocho_precisa` (valores fechados). Erro → 400 com `field`/`reason`
 *    (`type`, `range`, `enum`). O escore continua obrigatório nesta fatia.
 *  - D-PROD-440 (fatia 4, regra 4): a leitura trava o cocho (a MESMA trava do lançamento e da movimentação:
 *    `travarCocho`, ordem cocho → evento → posição). Com a sobra em kg (`sobra_estimada_kg`) dentro do ciclo ABERTO
 *    do cocho que já anda pelas passagens (`ritmo_trechos`): no pasto vazio, depois que o gado saiu, reajusta a
 *    passagem de quem saiu quando a sobra fica fora da tolerância (`reajusteCocho.js`); e põe as passagens do ciclo
 *    em dia com a medição (o gado que entrar depois começa com o saldo MEDIDO; o ponto do nível passa a ser a
 *    leitura — `saldo_ponto`). A leitura NÃO abre nem fecha ciclo e NÃO mexe em estoque.
 *  - D-PROD-441 (fatia 5, leitura como AJUSTE): com `sobra_estimada_kg` e `desvio_percentual`, a leitura FORA da
 *    tolerância (|desvio| > 15) exige `motivo_desvio` (400 `required`) da lista do lado certo (desvio < 0 →
 *    menos sal; > 0 → mais sal; senão 400 `enum`) — `leituraComoAjuste.js`, o espelho da conta da tela. Leitura
 *    antiga (sem kg ou sem desvio) continua valendo igual.
 *  - excluir a leitura marca o recibo da criação como EXCLUIDO (o reenvio do mesmo `operation_id` recebe 409
 *    `IDEMPOTENCY_EFEITO_EXCLUIDO`, nunca a leitura apagada de volta);
 *  - D-PROD-440: excluir a leitura que reajustou desfaz o reajuste (consumo e fator) com o ciclo aberto e refaz as
 *    passagens; com o ciclo já fechado, 409 `LEITURA_COCHO_REAJUSTE_EM_CICLO_FECHADO` e nada é apagado.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { consultarMudancas } from '../../shared/sincronizacao/mudancasIncrementais.js';
import { AppError } from '../../shared/errors/AppError.js';
import { STATUS_EXCLUIDO, executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { leituraCochoNotFound } from '../../shared/errors/AppError.js';
import { exigirEmpresaDoTenant, invalido, textoDoCorpo } from '../gestao/gestaoComum.js';
import { COCHO_PRECISA } from '../suplementacaoEventos/camposSobraLancamento.js';
import { MOTIVOS_MAIS, MOTIVOS_MENOS, SITUACAO_LEITURA, situacaoDoDesvio } from './leituraComoAjuste.js';
import { sincronizarPassagensDoCiclo } from '../suplementacaoEventos/passagensCocho.js';
import { desfazerReajusteDaLeitura, reajustarSeMedicaoNoPastoVazio } from '../suplementacaoEventos/reajusteCocho.js';
import { diaDoLancamento, travarCocho, ultimoEventoAtivoDoCocho } from '../suplementacaoEventos/suplementacaoCocho.js';
import { agoraDoServidor, diaNoFuso, normalizarFusoIana } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import {
  listarLeituras,
  buscarLeitura,
  buscarPonto,
  buscarFusoDaEmpresa,
  buscarNomeDoUsuario,
  inserirLeitura,
  excluirLeituraPorId,
} from './leituraCochoRepository.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';

const ENTIDADE = 'LeituraCocho';
export const ESCORES = Object.freeze(['VAZIO', 'ADEQUADO', 'CHEIO']);
/**
 * Fatia 5b: os valores de `acesso` que o servidor antigo aceitava. O campo saiu da tabela; a rota continua aceitando
 * estes valores (app antigo, fila do aparelho) para não recusar a leitura, e o serviço os ignora.
 */
export const ACESSOS_LEGADOS = Object.freeze(['BOM', 'RUIM']);
export const ESTRUTURAS = Object.freeze(['BOA', 'REPARO', 'QUEBRADA']);
/** D-PROD-437: por que a sobra estimada no campo saiu diferente da esperada pela conta do período. */
export const MOTIVOS_DESVIO = Object.freeze(['MAIS_ANIMAIS', 'PASTO_FRACO', 'PERDA', 'AGUA_LONGE', 'PASTO_BOM', 'COCHO_RUIM', 'GADO_SAIU', 'OUTRO']);
/** D-PROD-437: o que o cocho precisa (a mesma lista do lançamento). */
export { COCHO_PRECISA };
/** D-PROD-437: campos novos da leitura, opcionais (fingerprint só com os presentes). */
export const CAMPOS_NOVOS_LEITURA = Object.freeze(['sobra_estimada_kg', 'sobra_esperada_kg', 'desvio_percentual', 'motivo_desvio', 'cocho_precisa']);
/** Limites das colunas: kg em Decimal(12,3), desvio em Decimal(9,3). */
const MAX_KG = 999_999_999.999;
const MAX_DESVIO = 999_999.999;
/** Reserva quando a fazenda não tem fuso configurado (a leitura não é fato do rebanho). */
export const FUSO_RESERVA = 'America/Sao_Paulo';
const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** @param {Date|string} d */
const diaDe = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

/** Decimal do banco (ou número) → número; nulo → null. @param {unknown} v */
const numeroOuNulo = (v) => (v === null || v === undefined ? null : Number(v));

/**
 * Formato público da leitura (data como AAAA-MM-DD).
 * @param {any} r
 */
export const comoLeituraPublica = (r) => ({
  id: r.id,
  empresa_id: r.empresa_id,
  ponto_suplementacao_id: r.ponto_suplementacao_id,
  data_leitura: diaDe(r.data_leitura),
  escore: r.escore,
  estrutura: r.estrutura,
  observacoes: r.observacoes ?? null,
  registrado_por_nome: r.registrado_por_nome ?? null,
  sobra_estimada_kg: numeroOuNulo(r.sobra_estimada_kg),
  sobra_esperada_kg: numeroOuNulo(r.sobra_esperada_kg),
  desvio_percentual: numeroOuNulo(r.desvio_percentual),
  motivo_desvio: r.motivo_desvio ?? null,
  cocho_precisa: r.cocho_precisa ?? null,
  created_date: r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
  updated_date: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : r.updatedAt,
});

/** @param {unknown} v */
const semAcento = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();

/**
 * Valor fechado: obrigatório (sem padrão) ou com padrão quando ausente/nulo.
 * @param {unknown} valor
 * @param {string} campo
 * @param {readonly string[]} permitidos
 * @param {string|null} padrao
 */
const valorFechado = (valor, campo, permitidos, padrao) => {
  if (valor === undefined || valor === null || valor === '') {
    if (padrao) return padrao;
    throw invalido(`${campo} é obrigatório`, { field: campo, reason: 'obrigatorio' });
  }
  const v = semAcento(valor);
  if (!permitidos.includes(v)) {
    throw invalido(`${campo} deve ser um de: ${permitidos.join(', ')}`, { field: campo, reason: 'valor_invalido' });
  }
  return v;
};

/**
 * D-PROD-437 — número opcional da leitura (ausente/nulo → null).
 * @param {unknown} valor @param {string} campo @param {{ negativo?: boolean, maximo: number }} opcoes
 */
const numeroOpcional = (valor, campo, { negativo = false, maximo }) => {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== 'number' || !Number.isFinite(valor)) throw invalido(`${campo} deve ser número`, { field: campo, reason: 'type' });
  if ((!negativo && valor < 0) || Math.abs(valor) > maximo) throw invalido(`${campo} fora da faixa`, { field: campo, reason: 'range' });
  return valor;
};

/**
 * D-PROD-437 — valor fechado opcional da leitura (ausente/nulo/vazio → null).
 * @param {unknown} valor @param {string} campo @param {readonly string[]} permitidos
 */
const fechadoOpcional = (valor, campo, permitidos) => {
  if (valor === undefined || valor === null || valor === '') return null;
  const v = typeof valor === 'string' ? semAcento(valor) : '';
  if (!permitidos.includes(v)) throw invalido(`${campo} deve ser um de: ${permitidos.join(', ')}`, { field: campo, reason: 'enum' });
  return v;
};

/**
 * D-PROD-441 (fatia 5) — com a sobra em kg e o desvio, a leitura FORA da tolerância (|desvio| > 15, pelo valor
 * gravado: `situacaoDoDesvio`) exige o motivo, da lista do lado certo (desvio < 0 → menos sal; > 0 → mais sal).
 * Dentro, sem kg ou sem desvio (leitura antiga) → nada muda (o motivo, se vier, segue a lista geral).
 * @param {{ sobraEstimada: number|null, desvio: number|null, motivoDesvio: string|null }} p
 */
const exigirMotivoForaDaTolerancia = ({ sobraEstimada, desvio, motivoDesvio }) => {
  if (sobraEstimada === null || desvio === null) return;
  const situacao = situacaoDoDesvio(desvio);
  if (situacao === SITUACAO_LEITURA.DENTRO) return;
  if (motivoDesvio === null) {
    throw invalido('motivo_desvio é obrigatório quando a sobra sai da tolerância', { field: 'motivo_desvio', reason: 'required' });
  }
  const permitidos = situacao === SITUACAO_LEITURA.MENOS ? MOTIVOS_MENOS : MOTIVOS_MAIS;
  if (!permitidos.includes(motivoDesvio)) {
    throw invalido(`motivo_desvio deve ser um de: ${permitidos.join(', ')}`, { field: 'motivo_desvio', reason: 'enum' });
  }
};

/**
 * Dia AAAA-MM-DD válido no calendário (2026-02-30 não passa).
 * @param {unknown} valor
 */
const diaValido = (valor) => {
  if (typeof valor !== 'string' || !DIA.test(valor)) return null;
  const d = new Date(`${valor}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === valor ? valor : null;
};

/**
 * @param {any} contexto auth_context da requisição (`contexto.auth`)
 * @param {{ empresa_id?: string, ponto_suplementacao_id?: string, limit?: unknown }} filtros
 */
export const listar = async (contexto, filtros = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarLeituras(auth.clienteId, filtros);
  return registros.map(comoLeituraPublica);
};

/**
 * D-PROD-309 — o que mudou nas leituras de cocho desde a última sincronização do aparelho.
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{desde?: string, cursor?: string, limite?: number}} query
 */
export const mudancas = async (contexto, query) => {
  const auth = exigirAuthContext(contexto?.auth);
  return consultarMudancas({ clienteId: auth.clienteId, query, modelo: 'leituraCocho', entidadeAuditoria: ENTIDADE, publico: comoLeituraPublica });
};

/** Tipo do recibo de idempotência da criação (D-PROD-296). */
export const TIPO_OPERACAO_CRIAR = 'leitura_cocho_criar';

/** @param {unknown} valor */
const operationIdDaEntrada = (valor) => {
  if (valor === undefined || valor === null) return null;
  const chave = typeof valor === 'string' ? valor.trim() : '';
  if (chave.length < 8 || chave.length > 128) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'operation_id inválido', { details: { field: 'operation_id', reason: 'format' } });
  }
  return chave;
};

/**
 * D-PROD-440 — o ciclo ABERTO do cocho que contém o dia da leitura e já anda pelas passagens (`ritmo_trechos`), ou
 * null (sem lançamento, ciclo fechado, leitura de antes do abastecimento, ciclo antigo: a leitura não mexe nele).
 * Quem chama segura a trava do cocho.
 * @param {any} tx @param {string} clienteId @param {string} empresaId @param {string} pontoId @param {string} dia
 */
const cicloAbertoComPassagens = async (tx, clienteId, empresaId, pontoId, dia) => {
  const ev = await ultimoEventoAtivoDoCocho(tx, clienteId, empresaId, pontoId);
  if (!ev) return null;
  const dados = ev.dados ?? {};
  const fechado = dados.dias_periodo !== null && dados.dias_periodo !== undefined;
  const inicio = diaDoLancamento(dados.data_lancamento);
  if (fechado || !DIA.test(inicio) || dia < inicio || !Array.isArray(dados.ritmo_trechos)) return null;
  return ev;
};

/**
 * D-PROD-440 (regra 4) — a medição da leitura no ciclo aberto: reajuste no pasto vazio e as passagens em dia.
 * @param {any} tx @param {any} contexto @param {string} clienteId
 * @param {{ empresaId: string, pontoId: string, dia: string, sobraKg: number, leituraId: string }} m
 */
const aplicarMedicaoNoCiclo = async (tx, contexto, clienteId, { empresaId, pontoId, dia, sobraKg, leituraId }) => {
  const ev = await cicloAbertoComPassagens(tx, clienteId, empresaId, pontoId, dia);
  if (!ev) return;
  const origem = { tipo: 'leitura', id: leituraId };
  await reajustarSeMedicaoNoPastoVazio(tx, contexto, { evento: ev, dia, sobraMedidaKg: sobraKg, origem });
  await sincronizarPassagensDoCiclo(tx, contexto, { evento: ev, origem });
};

/**
 * Valida e grava uma leitura dentro da transação.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {any} contexto
 * @param {{clienteId: string, usuarioId: string, login?: string}} auth
 * @param {Record<string, unknown>} entrada
 */
const gravarLeitura = async (tx, contexto, auth, entrada) => {
  const empresaId = await exigirEmpresaDoTenant(tx, auth.clienteId, entrada.empresa_id);

  const pontoId = typeof entrada.ponto_suplementacao_id === 'string' ? entrada.ponto_suplementacao_id.trim() : '';
  if (!pontoId) throw invalido('ponto_suplementacao_id é obrigatório', { field: 'ponto_suplementacao_id', reason: 'obrigatorio' });
  const ponto = await buscarPonto(tx, auth.clienteId, pontoId);
  if (!ponto) throw invalido('cocho não encontrado neste tenant', { field: 'ponto_suplementacao_id', reason: 'ponto_inexistente' });
  if (ponto.empresa_id !== empresaId) {
    throw invalido('o cocho é de outra fazenda', { field: 'ponto_suplementacao_id', reason: 'ponto_de_outra_fazenda' });
  }
  if (!semAcento(ponto.categoria_ponto || 'COCHO').includes('COCHO')) {
    throw invalido('só cocho tem leitura (depósito não)', { field: 'ponto_suplementacao_id', reason: 'ponto_nao_e_cocho' });
  }
  // D-PROD-440: a mesma trava do lançamento e da movimentação (cocho → evento → posição).
  await travarCocho(tx, auth.clienteId, empresaId, ponto.id);

  const dia = diaValido(entrada.data_leitura);
  if (!dia) throw invalido('data_leitura deve ser uma data válida (AAAA-MM-DD)', { field: 'data_leitura', reason: 'data_invalida' });
  const empresa = await buscarFusoDaEmpresa(tx, auth.clienteId, empresaId);
  const fuso = normalizarFusoIana(empresa?.fuso_horario) || FUSO_RESERVA;
  const hoje = diaNoFuso(agoraDoServidor(), fuso);
  if (dia > hoje) {
    throw invalido(`a data ${dia} é posterior a hoje (${hoje}) na fazenda: só leitura já feita`, { field: 'data_leitura', reason: 'data_futura', hoje });
  }

  const escore = valorFechado(entrada.escore, 'escore', ESCORES, null);
  // Fatia 5b: `entrada.acesso` (app antigo, fila do aparelho) é ignorado: a coluna saiu.
  const estrutura = valorFechado(entrada.estrutura, 'estrutura', ESTRUTURAS, 'BOA');
  const observacoes = textoDoCorpo(entrada.observacoes, 'observacoes') ?? null;
  if (observacoes && [...observacoes].length > 2000) {
    throw invalido('observacoes passa de 2000 caracteres', { field: 'observacoes', reason: 'tamanho_excedido' });
  }

  // D-PROD-437: sobra estimada × esperada, o desvio, o motivo e o que o cocho precisa (todos opcionais).
  const sobraEstimada = numeroOpcional(entrada.sobra_estimada_kg, 'sobra_estimada_kg', { maximo: MAX_KG });
  const sobraEsperada = numeroOpcional(entrada.sobra_esperada_kg, 'sobra_esperada_kg', { maximo: MAX_KG });
  // D-PROD-441: o desvio é gravado em 3 casas (Decimal(9,3)); a tolerância é conferida já no valor gravado.
  const desvioBruto = numeroOpcional(entrada.desvio_percentual, 'desvio_percentual', { negativo: true, maximo: MAX_DESVIO });
  const desvio = desvioBruto === null ? null : Number(desvioBruto.toFixed(3));
  const motivoDesvio = fechadoOpcional(entrada.motivo_desvio, 'motivo_desvio', MOTIVOS_DESVIO);
  const cochoPrecisa = fechadoOpcional(entrada.cocho_precisa, 'cocho_precisa', COCHO_PRECISA);
  exigirMotivoForaDaTolerancia({ sobraEstimada, desvio, motivoDesvio });

  const usuario = await buscarNomeDoUsuario(tx, auth.clienteId, auth.usuarioId);
  const nome = (usuario?.nome || usuario?.login || auth.login || '').trim().slice(0, 255) || null;

  const registro = await inserirLeitura(tx, {
    cliente_id: auth.clienteId,
    empresa_id: empresaId,
    ponto_suplementacao_id: ponto.id,
    data_leitura: new Date(`${dia}T00:00:00.000Z`),
    escore,
    estrutura,
    observacoes,
    registrado_por_nome: nome,
    sobra_estimada_kg: sobraEstimada,
    sobra_esperada_kg: sobraEsperada,
    desvio_percentual: desvio,
    motivo_desvio: motivoDesvio,
    cocho_precisa: cochoPrecisa,
  });
  await registrarEvento(contexto, { acao: 'create', entidade: ENTIDADE, entidadeId: registro.id, dadosNovos: comoLeituraPublica(registro) }, tx);
  // D-PROD-440: com a sobra em kg, a medição entra no ciclo aberto (reajuste no pasto vazio; passagens em dia).
  if (sobraEstimada !== null) {
    await aplicarMedicaoNoCiclo(tx, contexto, auth.clienteId, { empresaId, pontoId: ponto.id, dia, sobraKg: sobraEstimada, leituraId: registro.id });
  }
  return registro;
};

/**
 * @param {any} contexto auth_context da requisição (`contexto.auth`)
 * @param {Record<string, unknown>} entrada
 */
export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const operationKey = operationIdDaEntrada(entrada.operation_id);
  if (!operationKey) {
    const criado = await prisma.$transaction((tx) => gravarLeitura(tx, contexto, auth, entrada));
    return comoLeituraPublica(criado);
  }
  // O fingerprint é do que define a leitura: o mesmo código com outro conteúdo é 409. D-PROD-437: os campos novos
  // entram só quando presentes — o reenvio de um app antigo (sem eles) continua dando replay do recibo antigo.
  const novosPresentes = Object.fromEntries(
    CAMPOS_NOVOS_LEITURA.filter((c) => entrada[c] !== undefined && entrada[c] !== null).map((c) => [c, entrada[c]])
  );
  const fingerprint = fingerprintDePayload({
    empresa_id: entrada.empresa_id ?? null,
    ponto_suplementacao_id: entrada.ponto_suplementacao_id ?? null,
    data_leitura: entrada.data_leitura ?? null,
    escore: entrada.escore ?? null,
    // Fatia 5b: o acesso não é mais gravado, mas continua no fingerprint como sempre esteve. O reenvio de uma leitura
    // de app antigo (com acesso) precisa casar com o recibo gravado antes da CONTRACT; tirar a chave daria 409.
    acesso: entrada.acesso ?? null,
    estrutura: entrada.estrutura ?? null,
    observacoes: entrada.observacoes ?? null,
    ...novosPresentes,
  });
  const idem = await prisma.$transaction((tx) =>
    executarComIdempotencia(tx, {
      clienteId: auth.clienteId,
      operationKey,
      tipoOperacao: TIPO_OPERACAO_CRIAR,
      fingerprint,
      executar: async () => ({ httpStatus: 201, body: comoLeituraPublica(await gravarLeitura(tx, contexto, auth, entrada)) }),
    })
  );
  return /** @type {ReturnType<typeof comoLeituraPublica>} */ (/** @type {unknown} */ (idem.body));
};

/**
 * @param {any} contexto auth_context da requisição (`contexto.auth`)
 * @param {string} id
 */
export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  await prisma.$transaction(async (tx) => {
    const existente = await buscarLeitura(tx, auth.clienteId, id);
    if (!existente) throw leituraCochoNotFound();
    // D-PROD-440: a trava do cocho; o reajuste que a leitura fez é desfeito (ciclo fechado → 409, nada é apagado).
    await travarCocho(tx, auth.clienteId, existente.empresa_id, existente.ponto_suplementacao_id);
    await guardarNaLixeira(contexto, tx, { entidade: ENTIDADE, id });
    await desfazerReajusteDaLeitura(tx, contexto, { leituraId: id });
    await excluirLeituraPorId(tx, auth.clienteId, id);
    // O recibo da criação (o mesmo `operation_id` que o aparelho repete quando a resposta se perdeu) vira marcador
    // EXCLUIDO na mesma transação (D-PROD-110): o reenvio responde 409 `IDEMPOTENCY_EFEITO_EXCLUIDO` em vez de
    // devolver o corpo de uma leitura apagada, que voltava a aparecer no aparelho como se existisse.
    await tx.operacaoIdempotente.updateMany({
      where: { cliente_id: auth.clienteId, tipo_operacao: TIPO_OPERACAO_CRIAR, status: 'committed', response_json: { path: ['id'], equals: id } },
      data: { status: STATUS_EXCLUIDO },
    });
    await registrarEvento(contexto, { acao: 'delete', entidade: ENTIDADE, entidadeId: id, dadosAnteriores: comoLeituraPublica(existente) }, tx);
    // Sem a medição, as passagens do ciclo aberto voltam ao saldo estimado (e o ponto do nível, ao anterior).
    if (existente.sobra_estimada_kg !== null && existente.sobra_estimada_kg !== undefined) {
      const ev = await cicloAbertoComPassagens(tx, auth.clienteId, existente.empresa_id, existente.ponto_suplementacao_id, diaDe(existente.data_leitura));
      if (ev) await sincronizarPassagensDoCiclo(tx, contexto, { evento: ev, origem: { tipo: 'leitura', id } });
    }
  });
};
