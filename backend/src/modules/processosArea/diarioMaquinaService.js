/**
 * Máquinas do serviço — o DIÁRIO da máquina: o que cada máquina fez num serviço (o dia, o deslocamento, a troca de
 * implemento, a parada, o abastecimento, a manutenção e os insumos da calda, com o controle da sobra).
 *
 * - A fazenda, o serviço e o bem saem SEMPRE da máquina do serviço (`MaquinaServico`): nunca do corpo. O cliente e o
 *   usuário saem da sessão.
 * - A máquina fora do serviço (`ativo = false`) e o serviço concluído não recebem registro novo (422).
 * - Saída de produto (insumos) e de combustível (abastecimento) baixa o estoque pelo MESMO motor do lançamento da
 *   atividade (`prepararEstoque` → `aplicarSaidaDoProcesso` → `numerarMovimentos`), com uma linha em
 *   `DiarioMaquinaProduto` por saída. O custo é da ATIVIDADE (`servico_id` da linha), não da máquina: o abastecimento do
 *   patrimônio não é usado aqui.
 * - D-PROD-760: o tipo `abastecimento` grava o abastecimento único da máquina (`AbastecimentoBem`, o do menu
 *   Abastecimentos) e a lista o mostra no formato do diário (`abastecimentoNoDiario.js`): uma baixa só.
 * - O POST é idempotente por `operation_id` (o recibo e a coluna única por cliente).
 * - A troca de implemento atualiza o implemento da máquina do serviço na mesma transação.
 * - O PATCH só fecha o deslocamento aberto (a hora de fim e/ou a leitura final do medidor).
 * - D-PROD-643 — o medidor segue o CADASTRO do bem (horímetro, odômetro ou contador; nunca fixo em horas): toda leitura
 *   do registro (as do dia e do deslocamento e a do abastecimento) é conferida contra a série do medidor do bem (não
 *   abaixo da anterior, não acima da posterior, salto acima do máximo do tipo volta para confirmar) e entra na série,
 *   então a leitura atual do bem passa a contar com ela. Bem sem medidor não recebe leitura. O deslocamento de bem com
 *   medidor pede a leitura de saída (a hora fica opcional); o de bem sem medidor pede a hora.
 * - Travas: a máquina do serviço (FOR UPDATE) → Empresa (FOR SHARE, em hojeDaEmpresa) → o estoque (helpers da E1).
 * - A linha do diário nunca é apagada.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { MENSAGEM_CONFLITO_IDEMPOTENTE, TRANSACAO_LONGA, emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { CASAS_QUANTIDADE, Dec, paraBanco as decimalParaBanco } from '../financeiro/decimalFinanceiro.js';
import { aplicarSaidaDoProcesso, numerarMovimentos, numeroMovimentoProvisorio } from '../estoqueFisico/estoqueFisicoMotor.js';
import { hojeDaEmpresa } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { buscarNomeDoUsuario } from './processoAreaRepository.js';
import { paraBanco } from './processoAreaService.js';
import { linhasPedidas, prepararEstoque } from './apontamentoAtividadeService.js';
import { exigirMaquinasServicoNoBanco, maquinaServicoInvalido } from './maquinasServicoBanco.js';
import { carregarServico, dataPura, servicoConcluidoEm, validarBem, validarOperador } from './servicoComum.js';
import { ehContador, maiorPonto, menorPonto, pontoDoCadastro, pontosVizinhos } from '../patrimonio/abastecimentoMedidor.js';
import { bancoTemManutencao } from '../manutencao/manutencaoBanco.js';
import { diarioExcluido } from './diarioMaquinaExcluido.js';
import { abastecimentosDoDiario, lancarNoDiario, porDataDecrescente } from './abastecimentoNoDiario.js';
import { VALOR_ATE_4_CASAS, exigirCasasDaMoeda, textoDinheiro } from '../../shared/casasDaMoeda.js';

export const TIPO_DIARIO_LANCAR = 'diario_maquina_lancar';

/** Os 7 tipos do registro (os mesmos do CHECK do banco). */
export const TIPOS_DIARIO = Object.freeze(['dia', 'deslocamento', 'troca_implemento', 'parada', 'abastecimento', 'manutencao', 'insumos']);

/**
 * Os campos que só valem num tipo (ou em alguns). Mandar um deles (não nulo) em outro tipo é `campo_fora_do_tipo`.
 * A sobra, o uso de sobra, a transferência e o descarte entram no tipo `insumos` (litros, destino, motivo, origem).
 * @type {Readonly<Record<string, ReadonlyArray<string>>>}
 */
const CAMPOS_DO_TIPO = Object.freeze({
  motivo_troca_implemento: ['troca_implemento'],
  volume_l: ['insumos'],
  produtos: ['insumos'],
  destino_implemento_id: ['insumos'],
  motivo: ['insumos'],
  origem_servico_id: ['insumos'],
  litros: ['insumos', 'abastecimento'],
  local_estoque_id: ['insumos', 'abastecimento'],
  produto_id: ['abastecimento'],
  leitura: ['abastecimento'],
  tipo_manutencao: ['manutencao'],
  descricao: ['manutencao'],
  horas_parada: ['manutencao'],
  custo: ['manutencao'],
});

/**
 * Os campos do registro do dia (horas, horímetro, área e parada). O tipo `insumos` é só dos produtos (a calda, o
 * combustível da sobra e o destino): mandar um destes nele é `campo_do_dia_em_insumos` (o dono decidiu, D-PROD-610).
 */
const CAMPOS_DO_DIA = Object.freeze(['hora_inicio', 'hora_fim', 'horimetro_inicial', 'horimetro_final', 'horas_deslocamento', 'area_feita', 'motivo_parada']);

const CASAS_4 = 4;
const CASAS_CUSTO_MANUTENCAO = 2;

/** O campo veio com valor (nulo, vazio e lista vazia contam como "não veio"). @param {unknown} v */
const informado = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);

/** Texto aparado (até `max`) ou nulo. @param {unknown} v @param {number} max */
const textoOuNulo = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** Decimal do corpo (texto com ponto, já conferido pelo schema) ou nulo. @param {unknown} v */
const decimalOuNulo = (v) => (informado(v) ? new Dec(String(v)) : null);

/** Decimal do banco em texto com as casas da coluna, ou nulo. @param {any} v @param {number} [casas] */
const textoDecimal = (v, casas = CASAS_4) => (v === null || v === undefined ? null : new Dec(v.toString()).toFixed(casas));

const MINUTOS_DO_DIA = 24 * 60;
/** `HH:MM` → minutos do dia. @param {string} h */
const minutos = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));

/**
 * As horas do deslocamento, em texto com 4 casas. Chegada antes da saída é a do dia seguinte (passou da meia-noite), a
 * mesma conta da tela. @param {string} inicio @param {string} fim
 */
export const horasEntre = (inicio, fim) => {
  const diferenca = minutos(fim) - minutos(inicio);
  return new Dec(diferenca < 0 ? diferenca + MINUTOS_DO_DIA : diferenca).dividedBy(60).toFixed(CASAS_4);
};

/** O registro do diário (ou a máquina do serviço) de outro tenant ou inexistente é "não encontrado" (sem oráculo). */
const diarioNaoEncontrado = () =>
  new AppError('APONTAMENTO_ATIVIDADE_NOT_FOUND', 'o registro do diário da máquina não foi encontrado', { details: { field: 'id', reason: 'diario_inexistente' } });
const maquinaServicoNaoEncontrada = () =>
  new AppError('APONTAMENTO_ATIVIDADE_NOT_FOUND', 'a máquina do serviço não foi encontrada', { details: { field: 'maquina_servico_id', reason: 'maquina_servico_inexistente' } });

/** O que a lista e a resposta leem do registro. */
export const SELECAO_DIARIO = Object.freeze({
  id: true,
  empresa_id: true,
  maquina_servico_id: true,
  servico_id: true,
  bem_id: true,
  tipo: true,
  data: true,
  hora_inicio: true,
  hora_fim: true,
  operador_id: true,
  operador_nome: true,
  implemento_bem_id: true,
  motivo_troca_implemento: true,
  horimetro_inicial: true,
  horimetro_final: true,
  horas_deslocamento: true,
  area_feita: true,
  parou: true,
  motivo_parada: true,
  observacao: true,
  volume_l: true,
  litros: true,
  destino_implemento_id: true,
  motivo: true,
  origem_servico_id: true,
  leitura: true,
  tipo_manutencao: true,
  descricao: true,
  horas_parada: true,
  custo: true,
  operation_id: true,
  usuario_id: true,
  usuario_nome: true,
  createdAt: true,
  updatedAt: true,
  produtos: {
    orderBy: { ordem: /** @type {const} */ ('asc') },
    select: {
      produto_id: true,
      local_estoque_id: true,
      unidade: true,
      quantidade: true,
      quantidade_estoque: true,
      produto: { select: { nome_produto: true } },
      movimento: { select: { valor_total: true } },
    },
  },
});

/**
 * O registro no formato da API: decimais em texto, data `AAAA-MM-DD`, produtos com o custo da saída (o gancho das rotas
 * tira `custo` de quem não vê custo).
 * @param {Record<string, any>} d
 */
export const comoDiarioPublico = (d) => ({
  id: d.id,
  empresa_id: d.empresa_id,
  maquina_servico_id: d.maquina_servico_id,
  servico_id: d.servico_id,
  bem_id: d.bem_id,
  tipo: d.tipo,
  data: dataPura(d.data),
  hora_inicio: d.hora_inicio ?? null,
  hora_fim: d.hora_fim ?? null,
  operador_id: d.operador_id,
  operador_nome: d.operador_nome,
  implemento_bem_id: d.implemento_bem_id ?? null,
  motivo_troca_implemento: d.motivo_troca_implemento ?? null,
  horimetro_inicial: textoDecimal(d.horimetro_inicial),
  horimetro_final: textoDecimal(d.horimetro_final),
  horas_deslocamento: textoDecimal(d.horas_deslocamento),
  area_feita: textoDecimal(d.area_feita),
  parou: Boolean(d.parou),
  motivo_parada: d.motivo_parada ?? null,
  observacao: d.observacao ?? null,
  volume_l: textoDecimal(d.volume_l),
  litros: textoDecimal(d.litros),
  destino_implemento_id: d.destino_implemento_id ?? null,
  motivo: d.motivo ?? null,
  origem_servico_id: d.origem_servico_id ?? null,
  leitura: textoDecimal(d.leitura),
  tipo_manutencao: d.tipo_manutencao ?? null,
  descricao: d.descricao ?? null,
  horas_parada: textoDecimal(d.horas_parada),
  custo: textoDinheiro(d.custo), // D-PROD-679
  operation_id: d.operation_id,
  usuario_id: d.usuario_id,
  usuario_nome: d.usuario_nome,
  createdAt: d.createdAt instanceof Date ? d.createdAt.toISOString() : d.createdAt,
  updatedAt: d.updatedAt instanceof Date ? d.updatedAt.toISOString() : d.updatedAt,
  produtos: (d.produtos ?? []).map((/** @type {Record<string, any>} */ p) => ({
    produto_id: p.produto_id,
    produto_nome: p.produto?.nome_produto ?? null,
    local_estoque_id: p.local_estoque_id,
    unidade: p.unidade,
    quantidade: textoDecimal(p.quantidade),
    quantidade_estoque: textoDecimal(p.quantidade_estoque),
    custo: textoDecimal(p.movimento?.valor_total, CASAS_CUSTO_MANUTENCAO),
  })),
});

/**
 * D-PROD-644: com a correção sem estorno no banco, o registro mostra só as linhas de produto em vigor (a linha corrigida
 * ou excluída fica, marcada, fora da resposta).
 */
export const SELECAO_DIARIO_EM_VIGOR = Object.freeze({ ...SELECAO_DIARIO, produtos: { ...SELECAO_DIARIO.produtos, where: { excluido_em: null } } });

/** @param {any} tx @param {string} cli @param {string} id */
const buscarDiario = (tx, cli, id) => tx.diarioMaquina.findFirst({ where: { cliente_id: cli, id }, select: SELECAO_DIARIO });

/**
 * A lista do diário da fazenda (filtros opcionais: a máquina do serviço e o serviço), do mais novo para o mais antigo.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{empresa_id: string, maquina_servico_id?: string, servico_id?: string}} filtros
 */
export const listarDiario = async (contexto, filtros) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  await exigirMaquinasServicoNoBanco(prisma);
  const empresaId = await exigirEmpresaDoTenant(prisma, cli, filtros.empresa_id);
  /** @type {Record<string, any>} */
  const where = { cliente_id: cli, empresa_id: empresaId };
  if (filtros.maquina_servico_id) where.maquina_servico_id = String(filtros.maquina_servico_id);
  if (filtros.servico_id) where.servico_id = String(filtros.servico_id);
  // D-PROD-644: o registro excluído (lógico) some da lista; antes da migration, a lista segue como antes.
  const emVigor = await bancoTemManutencao(prisma);
  if (emVigor) where.excluido_em = null;
  const linhas = await prisma.diarioMaquina.findMany({ where, select: emVigor ? SELECAO_DIARIO_EM_VIGOR : SELECAO_DIARIO, orderBy: [{ data: 'desc' }, { createdAt: 'desc' }] });
  const abastecimentos = await abastecimentosDoDiario(prisma, cli, empresaId, filtros);
  return [...linhas.map(comoDiarioPublico), ...abastecimentos].sort(porDataDecrescente);
};

/**
 * As conferências que não dependem do banco: o tipo, os campos de outro tipo e as exigências mínimas de cada tipo.
 * @param {Record<string, any>} e
 */
export const conferirCorpo = (e) => {
  const tipo = String(e.tipo ?? '');
  if (!TIPOS_DIARIO.includes(tipo)) throw maquinaServicoInvalido('tipo_invalido', `o tipo do registro deve ser um destes: ${TIPOS_DIARIO.join(', ')}`, { field: 'tipo' });
  for (const [campo, tipos] of Object.entries(CAMPOS_DO_TIPO)) {
    if (informado(e[campo]) && !tipos.includes(tipo)) {
      throw maquinaServicoInvalido('campo_fora_do_tipo', `o campo ${campo} não vale para o tipo ${tipo}`, { field: campo, tipo });
    }
  }
  if (tipo === 'insumos') {
    const campoDoDia = e.parou === true ? 'parou' : CAMPOS_DO_DIA.find((campo) => informado(e[campo]));
    if (campoDoDia) {
      throw maquinaServicoInvalido('campo_do_dia_em_insumos', `os insumos são só os produtos: o campo ${campoDoDia} vai no registro do dia`, { field: campoDoDia, tipo });
    }
  }
  // O deslocamento pode passar da meia-noite; os outros registros são de um dia só.
  if (tipo !== 'deslocamento' && informado(e.hora_inicio) && informado(e.hora_fim) && e.hora_fim < e.hora_inicio) {
    throw maquinaServicoInvalido('hora_fim_antes_inicio', 'a hora de fim não pode ser antes da hora de início', { field: 'hora_fim' });
  }
  const hi = decimalOuNulo(e.horimetro_inicial);
  const hf = decimalOuNulo(e.horimetro_final);
  if (hi && hf && hf.lt(hi)) throw maquinaServicoInvalido('horimetro_final_menor', 'o horímetro final não pode ser menor que o inicial', { field: 'horimetro_final' });
  if (e.parou === true && tipo !== 'parada' && !textoOuNulo(e.motivo_parada, 500)) {
    throw maquinaServicoInvalido('motivo_parada_obrigatorio', 'diga o motivo da parada', { field: 'motivo_parada' });
  }
  if (tipo !== 'parada' && e.parou !== true && textoOuNulo(e.motivo_parada, 500)) {
    throw maquinaServicoInvalido('motivo_parada_sem_parada', 'o motivo da parada só vale com "parou"', { field: 'motivo_parada' });
  }
  switch (tipo) {
    // D-PROD-643: o deslocamento pede a leitura de saída (bem com medidor) ou a hora de saída (sem medidor), conferido
    // com o cadastro do bem, dentro da transação.
    case 'troca_implemento':
      if (!informado(e.implemento_bem_id)) throw maquinaServicoInvalido('implemento_obrigatorio', 'a troca de implemento precisa do implemento novo', { field: 'implemento_bem_id' });
      break;
    case 'parada':
      if (!textoOuNulo(e.motivo_parada, 500)) throw maquinaServicoInvalido('motivo_parada_obrigatorio', 'diga o motivo da parada', { field: 'motivo_parada' });
      break;
    case 'abastecimento':
      if (!(decimalOuNulo(e.litros)?.gt(0) ?? false)) throw maquinaServicoInvalido('litros_obrigatorio', 'o abastecimento precisa dos litros (maior que zero)', { field: 'litros' });
      if (!informado(e.produto_id)) throw maquinaServicoInvalido('combustivel_obrigatorio', 'o abastecimento precisa do combustível', { field: 'produto_id' });
      if (!informado(e.local_estoque_id)) throw maquinaServicoInvalido('local_estoque_obrigatorio', 'o abastecimento precisa do depósito de onde sai o combustível', { field: 'local_estoque_id' });
      break;
    case 'manutencao':
      if (!textoOuNulo(e.tipo_manutencao, 64) && !textoOuNulo(e.descricao, 2000)) {
        throw maquinaServicoInvalido('manutencao_sem_descricao', 'a manutenção precisa do tipo ou da descrição', { field: 'descricao' });
      }
      // D-PROD-679: até 4 casas aqui; as casas da moeda da empresa são conferidas na transação (`exigirCasasDaMoeda`).
      if (informado(e.custo) && !VALOR_ATE_4_CASAS.test(String(e.custo))) {
        throw maquinaServicoInvalido('custo_invalido', 'o custo da manutenção tem no máximo 4 casas decimais', { field: 'custo' });
      }
      break;
    case 'insumos':
      if (!informado(e.produtos) && !informado(e.volume_l) && !informado(e.litros)) {
        throw maquinaServicoInvalido('insumos_vazio', 'os insumos precisam de produtos, do volume da calda ou dos litros', { field: 'produtos' });
      }
      if (informado(e.produtos) && !informado(e.local_estoque_id)) {
        throw maquinaServicoInvalido('local_estoque_obrigatorio', 'os produtos precisam do depósito de onde saem', { field: 'local_estoque_id' });
      }
      break;
    default:
      break;
  }
  return tipo;
};

/**
 * As linhas de saída do estoque do registro: os produtos dos insumos (todos do depósito do registro) ou o combustível do
 * abastecimento (uma linha em litros).
 * @param {string} tipo @param {Record<string, any>} e
 */
export const linhasDeSaida = (tipo, e) => {
  if (tipo === 'abastecimento') return [{ produto_id: e.produto_id, local_estoque_id: e.local_estoque_id, unidade: 'L', quantidade: String(e.litros) }];
  if (tipo === 'insumos' && informado(e.produtos)) {
    return e.produtos.map((/** @type {Record<string, any>} */ p) => ({ produto_id: p.produto_id, local_estoque_id: e.local_estoque_id, unidade: p.unidade, quantidade: p.quantidade }));
  }
  return [];
};

/**
 * D-PROD-643 — o bem da máquina do serviço com o medidor do cadastro (travado: FOR UPDATE, depois da Empresa).
 * @param {any} tx @param {string} cli @param {string} empresaId @param {string} bemId
 */
export const bemComMedidor = async (tx, cli, empresaId, bemId) => {
  await tx.$queryRaw`SELECT id FROM "BemPatrimonial" WHERE cliente_id = ${cli} AND empresa_id = ${empresaId} AND id = ${bemId} FOR UPDATE`;
  return tx.bemPatrimonial.findFirst({
    where: { cliente_id: cli, empresa_id: empresaId, id: bemId },
    select: { id: true, nome: true, medidor_tipo: true, medidor_unidade: true, medidor_leitura_atual: true, medidor_data_leitura: true, tipo: { select: { salto_maximo_medidor: true } } },
  });
};

/**
 * D-PROD-643 — confere as leituras do registro contra a série do medidor do bem, na data do registro: nenhuma abaixo
 * da anterior nem acima da posterior; o uso (final − inicial, ou − a anterior) acima do salto máximo do tipo volta para
 * confirmar (`confirmar_salto`). Bem sem medidor com leitura: 422. Sem leitura: nada a conferir.
 * @param {any} tx @param {string} cli @param {any} bem @param {string} dia
 * @param {{ inicial: import('decimal.js').Decimal|null, final: import('decimal.js').Decimal|null }} leituras
 * @param {{ confirmarSalto: boolean, excetoDiario?: string[], campoFinal?: string}} opcoes
 */
export const conferirLeituras = async (tx, cli, bem, dia, { inicial, final }, { confirmarSalto, excetoDiario = [], campoFinal = 'horimetro_final' }) => {
  if (!inicial && !final) return;
  const campo = final && !inicial ? campoFinal : 'horimetro_inicial';
  if (!ehContador(bem?.medidor_tipo)) {
    throw maquinaServicoInvalido('maquina_sem_medidor', 'esta máquina não tem medidor no cadastro: lance sem leitura', { field: campo });
  }
  // A série é por dia: leituras do MESMO dia (um abastecimento no meio do deslocamento, outro registro do dia) não
  // barram o registro; a conferência é contra os dias de antes e os de depois.
  const cadastro = pontoDoCadastro(bem);
  const vespera = new Date(new Date(`${dia}T00:00:00.000Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
  const [antes, depois] = await Promise.all([
    pontosVizinhos(tx, cli, bem.id, bem.medidor_tipo, vespera, { excetoDiario }),
    pontosVizinhos(tx, cli, bem.id, bem.medidor_tipo, dia, { excetoDiario }),
  ]);
  const anterior = maiorPonto(cadastro && cadastro.data <= dia ? cadastro : null, antes.anterior);
  const posterior = menorPonto(cadastro && cadastro.data > dia ? cadastro : null, depois.posterior);
  const menor = inicial ?? final;
  const maior = final ?? inicial;
  if (anterior && menor && menor.lt(new Dec(anterior.leitura))) {
    throw maquinaServicoInvalido('leitura_menor_que_anterior', `a leitura (${menor.toFixed()}) é menor que a de ${anterior.data} (${new Dec(anterior.leitura).toFixed()}): confira o número`, {
      field: campo,
      leitura_anterior: anterior.leitura,
      data_anterior: anterior.data,
      origem_anterior: anterior.origem,
    });
  }
  if (posterior && maior && maior.gt(new Dec(posterior.leitura))) {
    throw maquinaServicoInvalido('leitura_passa_posterior', `a leitura (${maior.toFixed()}) passa da de ${posterior.data} (${new Dec(posterior.leitura).toFixed()}): confira o número`, {
      field: final ? campoFinal : campo,
      leitura_posterior: posterior.leitura,
      data_posterior: posterior.data,
      origem_posterior: posterior.origem,
    });
  }
  const base = inicial ?? (anterior ? new Dec(anterior.leitura) : null);
  const teto = bem.tipo?.salto_maximo_medidor;
  if (final && base && teto !== null && teto !== undefined && final.minus(base).gt(new Dec(teto.toString())) && !confirmarSalto) {
    throw maquinaServicoInvalido('salto_grande', `o uso (${final.minus(base).toFixed()}) passa do salto máximo do medidor (${new Dec(teto.toString()).toFixed()}): confira e confirme`, {
      field: campoFinal,
      uso: final.minus(base).toFixed(CASAS_4),
      salto_maximo: new Dec(teto.toString()).toFixed(CASAS_4),
    });
  }
};

/**
 * Lançar um registro no diário da máquina do serviço. Idempotente por `operation_id`.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {Record<string, any>} entrada
 * @param {import('./dadosParaLixeira.js').Restauracao|null} [restauracao] D-PROD-730: a volta da lixeira. A exclusão não
 *   desfaz a troca de implemento, então a volta também não mexe na máquina do serviço.
 */
export const lancarDiario = async (contexto, entrada, restauracao = null) => {
  const auth = exigirAuthContext(contexto?.auth);
  await exigirMaquinasServicoNoBanco(getPrismaClient());
  const tipo = conferirCorpo(entrada);
  const operationId = String(entrada.operation_id);
  const corpo = async (/** @type {any} */ tx) => {
    const cli = auth.clienteId;
    const msId = String(entrada.maquina_servico_id);
    await tx.$queryRaw`SELECT id FROM "MaquinaServico" WHERE cliente_id = ${cli} AND id = ${msId} FOR UPDATE`;
    const ms = await tx.maquinaServico.findFirst({
      where: { cliente_id: cli, id: msId },
      select: { id: true, empresa_id: true, servico_id: true, bem_id: true, implemento_bem_id: true, ativo: true, bem: { select: { nome: true } } },
    });
    if (!ms) throw maquinaServicoNaoEncontrada();
    if (!ms.ativo) throw maquinaServicoInvalido('maquina_fora_do_servico', 'a máquina já saiu deste serviço', { field: 'maquina_servico_id' });
    if (await servicoConcluidoEm(tx, cli, ms.servico_id)) throw maquinaServicoInvalido('servico_concluido', 'o serviço já foi concluído', { field: 'maquina_servico_id' });
    const servico = await carregarServico(tx, cli, ms.servico_id, 'maquina_servico_id');
    const empresaId = ms.empresa_id;
    // D-PROD-679: o custo da manutenção nas casas da moeda da empresa.
    await exigirCasasDaMoeda(tx, cli, empresaId, { custo: entrada.custo }, (campo, casas) => maquinaServicoInvalido('custo_invalido', `o custo da manutenção tem no máximo ${casas} casas decimais na moeda da fazenda`, { field: campo, casas }));

    const data = String(entrada.data);
    const { hoje } = await hojeDaEmpresa(tx, cli, empresaId);
    if (data > hoje) throw maquinaServicoInvalido('data_futura', `a data ${data} é depois de hoje (${hoje}) na fazenda`, { field: 'data', data, hoje });
    const inicioServico = dataPura(servico.data);
    if (inicioServico && data < inicioServico) {
      throw maquinaServicoInvalido('data_antes_do_servico', `a data ${data} é antes do início do serviço (${inicioServico})`, { field: 'data', data, inicio: inicioServico });
    }

    const operador = await validarOperador(tx, cli, empresaId, String(entrada.operador_id));

    // D-PROD-643: o medidor do cadastro do bem (a leitura do abastecimento é a leitura do medidor naquele dia).
    const bem = await bemComMedidor(tx, cli, empresaId, ms.bem_id);
    if (tipo === 'deslocamento') {
      if (ehContador(bem?.medidor_tipo)) {
        if (!informado(entrada.horimetro_inicial)) {
          throw maquinaServicoInvalido('leitura_saida_obrigatoria', 'o deslocamento precisa da leitura do medidor na saída', { field: 'horimetro_inicial' });
        }
      } else if (!informado(entrada.hora_inicio)) {
        throw maquinaServicoInvalido('hora_inicio_obrigatoria', 'o deslocamento precisa da hora de início', { field: 'hora_inicio' });
      }
    }
    const leituraDoAbastecimento = tipo === 'abastecimento' ? decimalOuNulo(entrada.leitura) : null;
    await conferirLeituras(
      tx,
      cli,
      bem,
      data,
      leituraDoAbastecimento
        ? { inicial: null, final: leituraDoAbastecimento }
        : { inicial: decimalOuNulo(entrada.horimetro_inicial), final: decimalOuNulo(entrada.horimetro_final) },
      { confirmarSalto: entrada.confirmar_salto === true, campoFinal: leituraDoAbastecimento ? 'leitura' : 'horimetro_final' }
    );
    // D-PROD-760: o abastecimento é um registro só, o do Patrimônio (a volta da lixeira refaz a linha como ela era).
    if (tipo === 'abastecimento' && !restauracao) return lancarNoDiario(tx, contexto, cli, ms, entrada);
    const implementoId = informado(entrada.implemento_bem_id) ? String(entrada.implemento_bem_id) : null;
    if (implementoId) await validarBem(tx, cli, empresaId, implementoId, 'implemento', 'implemento_bem_id');
    if (tipo === 'troca_implemento' && implementoId === ms.implemento_bem_id && !restauracao) {
      throw maquinaServicoInvalido('implemento_igual', 'a máquina já está com este implemento', { field: 'implemento_bem_id' });
    }
    const destinoId = informado(entrada.destino_implemento_id) ? String(entrada.destino_implemento_id) : null;
    if (destinoId) await validarBem(tx, cli, empresaId, destinoId, 'implemento', 'destino_implemento_id');
    const origemId = informado(entrada.origem_servico_id) ? String(entrada.origem_servico_id) : null;
    if (origemId) {
      const origem = await carregarServico(tx, cli, origemId, 'origem_servico_id');
      if (origem.empresa_id !== empresaId) throw maquinaServicoInvalido('origem_servico_outra_fazenda', 'o serviço de origem é de outra fazenda', { field: 'origem_servico_id' });
    }

    // O mesmo caminho de baixa do lançamento da atividade (o "processo" e a "etapa" que os helpers esperam).
    const rotulo = [servico.tipo_atividade_nome, servico.area_nome, ms.bem?.nome].filter(Boolean).join(' · ');
    const processo = { id: null, empresa_id: empresaId, area_nome: servico.area_nome, modelo_processo_nome: null, avulso: true };
    const etapa = { id: null, ordem: null, tipo_atividade_nome: servico.tipo_atividade_nome, tipoAtividade: { pede_produto: true } };
    const novas = linhasPedidas(etapa, restauracao?.linhas ?? linhasDeSaida(tipo, entrada));
    const preparo = novas.length ? await prepararEstoque(tx, cli, processo, etapa, novas, []) : null;

    const horaInicio = informado(entrada.hora_inicio) ? String(entrada.hora_inicio) : null;
    const horaFim = informado(entrada.hora_fim) ? String(entrada.hora_fim) : null;
    let horasDeslocamento = informado(entrada.horas_deslocamento) ? String(entrada.horas_deslocamento) : null;
    if (tipo === 'deslocamento' && horasDeslocamento === null && horaInicio && horaFim) horasDeslocamento = horasEntre(horaInicio, horaFim);

    const usuario = await buscarNomeDoUsuario(tx, cli, auth.usuarioId);
    const usuarioNome = String(usuario?.nome || usuario?.login || auth.login || auth.usuarioId).trim().slice(0, 255);
    const dec = (/** @type {unknown} */ v) => (informado(v) ? String(v) : null);
    const { id } = await tx.diarioMaquina.create({
      data: {
        cliente_id: cli,
        empresa_id: empresaId,
        maquina_servico_id: ms.id,
        servico_id: ms.servico_id,
        bem_id: ms.bem_id,
        tipo,
        data: paraBanco(data),
        hora_inicio: horaInicio,
        hora_fim: horaFim,
        operador_id: operador.id,
        operador_nome: operador.nome,
        implemento_bem_id: implementoId,
        motivo_troca_implemento: textoOuNulo(entrada.motivo_troca_implemento, 500),
        horimetro_inicial: dec(entrada.horimetro_inicial),
        horimetro_final: dec(entrada.horimetro_final),
        horas_deslocamento: horasDeslocamento,
        area_feita: dec(entrada.area_feita),
        parou: tipo === 'parada' ? true : entrada.parou === true,
        motivo_parada: textoOuNulo(entrada.motivo_parada, 500),
        observacao: textoOuNulo(entrada.observacao, 2000),
        volume_l: dec(entrada.volume_l),
        litros: dec(entrada.litros),
        destino_implemento_id: destinoId,
        motivo: textoOuNulo(entrada.motivo, 500),
        origem_servico_id: origemId,
        leitura: dec(entrada.leitura),
        tipo_manutencao: textoOuNulo(entrada.tipo_manutencao, 64),
        descricao: textoOuNulo(entrada.descricao, 2000),
        horas_parada: dec(entrada.horas_parada),
        custo: dec(entrada.custo),
        operation_id: operationId,
        usuario_id: auth.usuarioId,
        usuario_nome: usuarioNome,
      },
      select: { id: true },
    });

    if (tipo === 'troca_implemento' && !restauracao) {
      await tx.maquinaServico.update({ where: { cliente_id_id: { cliente_id: cli, id: ms.id } }, data: { implemento_bem_id: implementoId }, select: { id: true } });
    }

    if (preparo) {
      const motivo = `Diário da máquina (${tipo === 'abastecimento' ? 'abastecimento' : 'insumos'}): ${rotulo}`.slice(0, 200);
      const movimentos = [];
      for (const [indice, linha] of novas.entries()) {
        const p = preparo.produtos.get(linha.produto_id);
        const local = preparo.locais.get(linha.local_estoque_id);
        const q = preparo.quantidades[indice];
        const r = await aplicarSaidaDoProcesso(tx, contexto, {
          empresaId,
          produto: p,
          local: { id: local.id, nome: local.nome },
          quantidadeKg: q.quantidadeEstoque,
          dia: data,
          origem: { operacaoId: id, motivo },
          numeroMovimento: numeroMovimentoProvisorio(),
          contextoErro: { field: tipo === 'abastecimento' ? 'produto_id' : 'produtos', indice },
          lotes: linha.lotes ?? null,
        });
        movimentos.push(r.movimento.id);
        await tx.diarioMaquinaProduto.create({
          data: {
            cliente_id: cli,
            empresa_id: empresaId,
            diario_maquina_id: id,
            servico_id: ms.servico_id,
            ordem: indice + 1,
            produto_id: p.id,
            local_estoque_id: local.id,
            unidade: q.unidade ?? linha.unidade,
            quantidade: linha.quantidade,
            fator: decimalParaBanco(q.fator, CASAS_QUANTIDADE),
            quantidade_estoque: decimalParaBanco(q.quantidadeEstoque, CASAS_QUANTIDADE),
            movimentacao_estoque_id: r.movimento.id,
          },
          select: { id: true },
        });
      }
      await numerarMovimentos(tx, cli, movimentos);
    }
    await restauracao?.aoGravar(tx, id);

    await registrarEvento(
      contexto,
      {
        acao: 'create',
        entidade: 'DiarioMaquina',
        entidadeId: id,
        dadosNovos: {
          maquina_servico_id: ms.id,
          servico_id: ms.servico_id,
          tipo,
          data,
          operador_id: operador.id,
          ...(tipo === 'troca_implemento' ? { implemento_anterior: ms.implemento_bem_id, implemento_novo: implementoId } : {}),
          ...(novas.length ? { produtos: novas.map((l) => ({ produto_id: l.produto_id, local_estoque_id: l.local_estoque_id, unidade: l.unidade, quantidade: l.quantidade })) } : {}),
        },
      },
      tx
    );
    return comoDiarioPublico(await buscarDiario(tx, cli, id));
  };

  const r = await emTransacao(
    TRANSACAO_LONGA,
    (tx) =>
      executarComIdempotencia(tx, {
        clienteId: auth.clienteId,
        operationKey: operationId,
        tipoOperacao: TIPO_DIARIO_LANCAR,
        fingerprint: fingerprintDePayload({ diario: true, ...entrada, operation_id: undefined }),
        executar: async () => ({ httpStatus: 201, body: await corpo(tx) }),
      }),
    {
      operation_id: {
        erro: () => new AppError('CONCURRENCY_CONFLICT', MENSAGEM_CONFLITO_IDEMPOTENTE),
        conferir: async (tx) => {
          const daChave = { where: { cliente_id: auth.clienteId, operation_id: operationId }, select: { id: true } };
          return (await tx.diarioMaquina.findFirst(daChave)) ?? (await tx.abastecimentoBem.findFirst(daChave));
        },
      },
    }
  );
  return r.body;
};

/** A chegada pedida é a que já está gravada? @param {any} d @param {any} entrada */
const mesmaChegada = (d, entrada) => {
  const horaFim = informado(entrada.hora_fim) ? String(entrada.hora_fim) : null;
  return horaFim === (d.hora_fim ?? null) && textoDecimal(decimalOuNulo(entrada.horimetro_final)) === textoDecimal(d.horimetro_final);
};

/**
 * Fechar o deslocamento aberto: grava a hora de fim (e as horas, se ainda nulas) e/ou a leitura final do medidor.
 * D-PROD-643: bem com medidor fecha pela leitura de chegada (a hora fica opcional); sem medidor, pela hora. Outro tipo
 * ou já fechado: 422.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} diarioId
 * @param {{hora_fim?: string|null, horimetro_final?: string|null, confirmar_salto?: boolean}} entrada
 */
export const fecharDeslocamento = async (contexto, diarioId, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  await exigirMaquinasServicoNoBanco(getPrismaClient());
  return emTransacao(TRANSACAO_LONGA, async (tx) => {
    const cli = auth.clienteId;
    await tx.$queryRaw`SELECT id FROM "DiarioMaquina" WHERE cliente_id = ${cli} AND id = ${diarioId} FOR UPDATE`;
    const d = await tx.diarioMaquina.findFirst({
      where: { cliente_id: cli, id: diarioId },
      select: { id: true, tipo: true, empresa_id: true, bem_id: true, data: true, hora_inicio: true, hora_fim: true, horas_deslocamento: true, horimetro_inicial: true, horimetro_final: true, createdAt: true },
    });
    if (!d || (await diarioExcluido(tx, cli, d.id))) throw diarioNaoEncontrado();
    if (d.tipo !== 'deslocamento') throw maquinaServicoInvalido('nao_e_deslocamento', 'só o deslocamento aberto recebe a chegada', { field: 'hora_fim', tipo: d.tipo });
    if (d.hora_fim || d.horimetro_final !== null) {
      // A resposta se perdeu e a pessoa tocou de novo: a mesma chegada já está gravada, nada muda.
      if (mesmaChegada(d, entrada)) return comoDiarioPublico(await buscarDiario(tx, cli, d.id));
      throw maquinaServicoInvalido('deslocamento_ja_fechado', 'o deslocamento já foi fechado', { field: 'hora_fim', hora_fim: d.hora_fim });
    }
    const horaFim = informado(entrada.hora_fim) ? String(entrada.hora_fim) : null;
    const final = decimalOuNulo(entrada.horimetro_final);
    await hojeDaEmpresa(tx, cli, d.empresa_id);
    const bem = await bemComMedidor(tx, cli, d.empresa_id, d.bem_id);
    const comMedidor = ehContador(bem?.medidor_tipo);
    if (comMedidor && !final) throw maquinaServicoInvalido('leitura_chegada_obrigatoria', 'o deslocamento fecha com a leitura do medidor na chegada', { field: 'horimetro_final' });
    if (!comMedidor && !horaFim) throw maquinaServicoInvalido('hora_fim_obrigatoria', 'o deslocamento fecha com a hora de chegada', { field: 'hora_fim' });
    const inicial = d.horimetro_inicial === null ? null : new Dec(d.horimetro_inicial.toString());
    if (final && inicial && final.lt(inicial)) {
      throw maquinaServicoInvalido('horimetro_final_menor', 'a leitura da chegada não pode ser menor que a da saída', { field: 'horimetro_final' });
    }
    if (final) {
      await conferirLeituras(tx, cli, bem, dataPura(d.data), { inicial, final }, { confirmarSalto: entrada.confirmar_salto === true, excetoDiario: [d.id] });
    }
    /** @type {Record<string, any>} */
    const campos = {};
    if (horaFim) campos.hora_fim = horaFim;
    if (final) campos.horimetro_final = final.toFixed(CASAS_4);
    if (horaFim && d.hora_inicio && d.horas_deslocamento === null) campos.horas_deslocamento = horasEntre(d.hora_inicio, horaFim);
    await tx.diarioMaquina.update({ where: { cliente_id_id: { cliente_id: cli, id: d.id } }, data: campos, select: { id: true } });
    await registrarEvento(
      contexto,
      { acao: 'update', entidade: 'DiarioMaquina', entidadeId: d.id, dadosAnteriores: { hora_fim: null, horimetro_final: null }, dadosNovos: campos },
      tx
    );
    return comoDiarioPublico(await buscarDiario(tx, cli, d.id));
  });
};
