/**
 * D-PROD-644 — correção SEM estorno visível do diário da máquina do serviço.
 *
 * - Corrigir (`PATCH /processos-area/diario-maquina/:id/corrigir`) edita o PRÓPRIO registro: os mesmos campos e as
 *   mesmas validações do lançamento (o tipo e a máquina do serviço não mudam). Quando mexe no que saiu do estoque (os
 *   produtos, o depósito, o combustível, os litros ou a data), as linhas em vigor são devolvidas por dentro e as novas
 *   entram, na mesma transação (o mesmo mecanismo do lançamento avulso): o estorno existe só no razão do estoque, a linha
 *   antiga fica marcada (`excluido_em`) fora da resposta, e o diário mostra um registro só, corrigido.
 * - Excluir (`DELETE /processos-area/diario-maquina/:id`) é LÓGICO: `excluido_em` e quem excluiu; o registro some da
 *   lista; o que saiu do estoque volta por dentro (com o recálculo quando há movimento depois). A linha nunca é apagada.
 * - Quem alterou e o antes/depois ficam na auditoria, fora do histórico.
 * - Serviço concluído recusa (422 `servico_concluido`): o serviço fechado só reabre com permissão (fora desta fatia).
 * - A troca de implemento corrigida atualiza a máquina do serviço só se ela ainda estiver com o implemento antigo; a
 *   exclusão não desfaz a troca (a máquina do serviço tem a própria tela).
 * - Antes da migration 20270103100000_manutencao_bem as duas rotas respondem 422 `manutencao_indisponivel`.
 * - D-PROD-760: o abastecimento é o registro único da máquina (`abastecimentoNoDiario.js`): corrige-se e exclui-se lá.
 * - Travas: a máquina do serviço (FOR UPDATE) → o registro (FOR UPDATE) → Empresa (FOR SHARE, em hojeDaEmpresa) → o
 *   estoque (helpers da E1), a mesma ordem do lançamento.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError, processoAreaInvalido } from '../../shared/errors/AppError.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { MENSAGEM_CONFLITO_IDEMPOTENTE, TRANSACAO_LONGA, emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { CASAS_QUANTIDADE, Dec, paraBanco as decimalParaBanco } from '../financeiro/decimalFinanceiro.js';
import { numerarMovimentos } from '../estoqueFisico/estoqueFisicoMotor.js';
import { hojeDaEmpresa } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { buscarNomeDoUsuario } from './processoAreaRepository.js';
import { paraBanco } from './processoAreaService.js';
import { linhasPedidas, prepararEstoque } from './apontamentoAtividadeService.js';
import { exigirMaquinasServicoNoBanco, maquinaServicoInvalido } from './maquinasServicoBanco.js';
import { carregarServico, dataPura, servicoConcluidoEm, validarBem, validarOperador } from './servicoComum.js';
import { SELECAO_DIARIO_EM_VIGOR, bemComMedidor, comoDiarioPublico, conferirCorpo, conferirLeituras, horasEntre, linhasDeSaida } from './diarioMaquinaService.js';
import { exigirManutencaoNoBanco } from '../manutencao/manutencaoBanco.js';
import { baixarLinhas, devolverLinhas, devolverNaExclusao, exigirNadaDepois } from '../manutencao/saidaEstoqueRegistro.js';
import { exigirCasasDaMoeda, textoDinheiro } from '../../shared/casasDaMoeda.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { linhasParaRefazer, nomeNaLixeira } from './dadosParaLixeira.js';
import { corrigirNoDiario, ehAbastecimentoDoDiario, excluirNoDiario } from './abastecimentoNoDiario.js';

export const TIPO_DIARIO_CORRIGIR = 'diario_maquina_corrigir';

/** Os campos que mexem no que saiu do estoque: com um deles, a saída é refeita por dentro. */
const CAMPOS_DO_ESTOQUE = Object.freeze(['produtos', 'local_estoque_id', 'produto_id', 'litros', 'data']);

const diarioNaoEncontrado = () =>
  new AppError('APONTAMENTO_ATIVIDADE_NOT_FOUND', 'o registro do diário da máquina não foi encontrado', { details: { field: 'id', reason: 'diario_inexistente' } });

/** A seleção da correção: o registro em vigor e, das linhas de produto em vigor, o que a devolução precisa. */
const SELECAO_CORRECAO = Object.freeze({
  ...SELECAO_DIARIO_EM_VIGOR,
  excluido_em: true,
  produtos: {
    ...SELECAO_DIARIO_EM_VIGOR.produtos,
    select: { ...SELECAO_DIARIO_EM_VIGOR.produtos.select, id: true, ordem: true, movimentacao_estoque_id: true, local: { select: { nome: true } } },
  },
});

/** Decimal do banco em texto (4 casas), ou nulo. @param {any} v */
const texto = (v) => (v === null || v === undefined ? null : new Dec(v.toString()).toFixed(4));
/** O campo veio com valor. @param {unknown} v */
const informado = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
/** Texto aparado (até `max`) ou nulo. @param {unknown} v @param {number} max */
const textoOuNulo = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** Como a tela chama cada tipo (o nome do item na lixeira). @type {Record<string, string>} */
const NOME_DO_TIPO = Object.freeze({
  dia: 'Dia de trabalho',
  deslocamento: 'Deslocamento',
  troca_implemento: 'Troca de implemento',
  parada: 'Parada',
  abastecimento: 'Abastecimento',
  manutencao: 'Manutenção',
  insumos: 'Insumos',
});

/**
 * O registro gravado no formato do corpo do lançamento (a base que a correção sobrescreve campo a campo).
 * @param {Record<string, any>} d
 */
const corpoDoRegistro = (d) => {
  const linhas = d.produtos ?? [];
  return {
    tipo: d.tipo,
    data: dataPura(d.data),
    hora_inicio: d.hora_inicio,
    hora_fim: d.hora_fim,
    operador_id: d.operador_id,
    implemento_bem_id: d.implemento_bem_id,
    motivo_troca_implemento: d.motivo_troca_implemento,
    horimetro_inicial: texto(d.horimetro_inicial),
    horimetro_final: texto(d.horimetro_final),
    horas_deslocamento: texto(d.horas_deslocamento),
    area_feita: texto(d.area_feita),
    parou: d.tipo === 'parada' ? undefined : Boolean(d.parou),
    motivo_parada: d.motivo_parada,
    observacao: d.observacao,
    volume_l: texto(d.volume_l),
    litros: texto(d.litros),
    destino_implemento_id: d.destino_implemento_id,
    motivo: d.motivo,
    origem_servico_id: d.origem_servico_id,
    leitura: texto(d.leitura),
    tipo_manutencao: d.tipo_manutencao,
    descricao: d.descricao,
    horas_parada: texto(d.horas_parada),
    custo: textoDinheiro(d.custo), // D-PROD-679: as casas da moeda, sem cortar
    produtos: d.tipo === 'insumos' && linhas.length ? linhas.map((/** @type {any} */ l) => ({ produto_id: l.produto_id, quantidade: texto(l.quantidade), unidade: l.unidade })) : null,
    local_estoque_id: (d.tipo === 'insumos' || d.tipo === 'abastecimento') && linhas.length ? linhas[0].local_estoque_id : null,
    produto_id: d.tipo === 'abastecimento' && linhas.length ? linhas[0].produto_id : null,
  };
};

/** O retrato para a auditoria (antes/depois). @param {Record<string, any>} d */
const retrato = (d) => {
  const { produtos, ...resto } = comoDiarioPublico(d);
  return { ...resto, produtos: produtos.map((/** @type {any} */ p) => ({ produto_id: p.produto_id, local_estoque_id: p.local_estoque_id, unidade: p.unidade, quantidade: p.quantidade })) };
};

/** Os estornos internos já gravados nas linhas deste registro. */
const estornosDoDiario = async (/** @type {any} */ tx, /** @type {string} */ cli, /** @type {string} */ id) =>
  (
    await tx.diarioMaquinaProduto.findMany({ where: { cliente_id: cli, diario_maquina_id: id, NOT: { movimentacao_estorno_id: null } }, select: { movimentacao_estorno_id: true } })
  ).map((/** @type {any} */ l) => /** @type {string} */ (l.movimentacao_estorno_id));

/** Marca a linha devolvida (estorno interno) como fora de vigor. */
const marcarLinhaDevolvida = (/** @type {any} */ tx, /** @type {string} */ cli) => async (/** @type {string} */ linhaId, /** @type {string} */ estornoId) => {
  await tx.diarioMaquinaProduto.update({
    where: { cliente_id_id: { cliente_id: cli, id: linhaId } },
    data: { movimentacao_estorno_id: estornoId, excluido_em: new Date() },
    select: { id: true },
  });
};

/**
 * Trava a máquina do serviço e o registro (nesta ordem, a do lançamento) e lê o registro em vigor.
 * @param {any} tx @param {string} cli @param {string} id
 */
const travarELer = async (tx, cli, id) => {
  const base = await tx.diarioMaquina.findFirst({ where: { cliente_id: cli, id }, select: { maquina_servico_id: true } });
  if (!base) throw diarioNaoEncontrado();
  await tx.$queryRaw`SELECT id FROM "MaquinaServico" WHERE cliente_id = ${cli} AND id = ${base.maquina_servico_id} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "DiarioMaquina" WHERE cliente_id = ${cli} AND id = ${id} FOR UPDATE`;
  const d = await tx.diarioMaquina.findFirst({ where: { cliente_id: cli, id }, select: SELECAO_CORRECAO });
  if (!d || d.excluido_em) throw diarioNaoEncontrado();
  if (await servicoConcluidoEm(tx, cli, d.servico_id)) {
    throw maquinaServicoInvalido('servico_concluido', 'o serviço já foi concluído: o registro não pode mais ser corrigido nem excluído', { field: 'id' });
  }
  const ms = await tx.maquinaServico.findFirst({
    where: { cliente_id: cli, id: d.maquina_servico_id },
    select: { id: true, implemento_bem_id: true, tipo_atividade_nome: true, area_nome: true, bem: { select: { nome: true } } },
  });
  return { d, ms };
};

/** O nome de quem grava. @param {any} tx @param {string} cli @param {any} auth */
const nomeDoUsuario = async (tx, cli, auth) => {
  const usuario = await buscarNomeDoUsuario(tx, cli, auth.usuarioId);
  return String(usuario?.nome || usuario?.login || auth.login || auth.usuarioId).trim().slice(0, 255);
};

/**
 * Corrigir o registro do diário: edita o próprio registro, com o estoque ajustado por dentro. Com um campo do estoque,
 * `operation_id` é obrigatório (o comando é idempotente por ele).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} id @param {Record<string, any>} entrada
 */
export const corrigirDiario = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  await exigirMaquinasServicoNoBanco(prisma, 'id');
  await exigirManutencaoNoBanco(prisma, 'id');
  const mexeEstoque = CAMPOS_DO_ESTOQUE.some((k) => entrada[k] !== undefined);
  if (mexeEstoque && !entrada.operation_id) throw processoAreaInvalido('operation_id_obrigatorio');

  const corpo = async (/** @type {any} */ tx) => {
    if (await ehAbastecimentoDoDiario(tx, cli, id)) return corrigirNoDiario(tx, contexto, id, entrada);
    const { d, ms } = await travarELer(tx, cli, id);
    if (entrada.tipo !== undefined && entrada.tipo !== d.tipo) {
      throw maquinaServicoInvalido('tipo_nao_muda', 'o tipo do registro não muda na correção: exclua e lance de novo', { field: 'tipo' });
    }
    const campos = Object.fromEntries(Object.entries(entrada).filter(([k]) => k !== 'operation_id' && k !== 'tipo' && k !== 'confirmar_salto'));
    const junto = /** @type {Record<string, any>} */ ({ ...corpoDoRegistro(d), ...campos, tipo: d.tipo });
    conferirCorpo(junto);
    const servico = await carregarServico(tx, cli, d.servico_id, 'id');
    const empresaId = d.empresa_id;
    // D-PROD-679: o custo da manutenção nas casas da moeda da empresa.
    await exigirCasasDaMoeda(tx, cli, empresaId, { custo: junto.custo }, (campo, casas) => maquinaServicoInvalido('custo_invalido', `o custo da manutenção tem no máximo ${casas} casas decimais na moeda da fazenda`, { field: campo, casas }));
    const data = String(junto.data);
    const { hoje } = await hojeDaEmpresa(tx, cli, empresaId);
    if (data > hoje) throw maquinaServicoInvalido('data_futura', `a data ${data} é depois de hoje (${hoje}) na fazenda`, { field: 'data', data, hoje });
    const inicioServico = dataPura(servico.data);
    if (inicioServico && data < inicioServico) {
      throw maquinaServicoInvalido('data_antes_do_servico', `a data ${data} é antes do início do serviço (${inicioServico})`, { field: 'data', data, inicio: inicioServico });
    }
    // Quem já estava no registro continua, mesmo se saiu da fazenda depois: só o operador novo é conferido.
    const operador = String(junto.operador_id) === d.operador_id ? { id: d.operador_id, nome: d.operador_nome } : await validarOperador(tx, cli, empresaId, String(junto.operador_id));
    // D-PROD-643: as leituras corrigidas (ou a data) são conferidas de novo contra a série do medidor do bem, sem o
    // próprio registro.
    if (['horimetro_inicial', 'horimetro_final', 'leitura', 'data'].some((k) => entrada[k] !== undefined)) {
      const bem = await bemComMedidor(tx, cli, empresaId, d.bem_id);
      const leituraAbast = d.tipo === 'abastecimento' && informado(junto.leitura) ? new Dec(String(junto.leitura)) : null;
      await conferirLeituras(
        tx,
        cli,
        bem,
        data,
        leituraAbast
          ? { inicial: null, final: leituraAbast }
          : {
              inicial: informado(junto.horimetro_inicial) ? new Dec(String(junto.horimetro_inicial)) : null,
              final: informado(junto.horimetro_final) ? new Dec(String(junto.horimetro_final)) : null,
            },
        { confirmarSalto: entrada.confirmar_salto === true, excetoDiario: [d.id], campoFinal: leituraAbast ? 'leitura' : 'horimetro_final' }
      );
    }
    const implementoId = informado(junto.implemento_bem_id) ? String(junto.implemento_bem_id) : null;
    if (implementoId && implementoId !== d.implemento_bem_id) await validarBem(tx, cli, empresaId, implementoId, 'implemento', 'implemento_bem_id');
    const destinoId = informado(junto.destino_implemento_id) ? String(junto.destino_implemento_id) : null;
    if (destinoId && destinoId !== d.destino_implemento_id) await validarBem(tx, cli, empresaId, destinoId, 'implemento', 'destino_implemento_id');
    const origemId = informado(junto.origem_servico_id) ? String(junto.origem_servico_id) : null;
    if (origemId && origemId !== d.origem_servico_id) {
      const origem = await carregarServico(tx, cli, origemId, 'origem_servico_id');
      if (origem.empresa_id !== empresaId) throw maquinaServicoInvalido('origem_servico_outra_fazenda', 'o serviço de origem é de outra fazenda', { field: 'origem_servico_id' });
    }

    const vigentes = d.produtos ?? [];
    const novasCorpo = linhasDeSaida(d.tipo, junto);
    if (mexeEstoque && (vigentes.length || novasCorpo.length)) {
      const rotulo = [servico.tipo_atividade_nome, servico.area_nome, ms?.bem?.nome].filter(Boolean).join(' · ');
      const processo = { id: null, empresa_id: empresaId, area_nome: servico.area_nome, modelo_processo_nome: null, avulso: true };
      const etapa = { id: null, ordem: null, tipo_atividade_nome: servico.tipo_atividade_nome, tipoAtividade: { pede_produto: true } };
      const novas = linhasPedidas(etapa, novasCorpo);
      const preparo = await prepararEstoque(tx, cli, processo, etapa, novas, vigentes);
      const ignorar = await estornosDoDiario(tx, cli, d.id);
      await exigirNadaDepois(tx, cli, { empresaId, vigentes, ignorar });
      const estornos = await devolverLinhas(tx, contexto, cli, {
        empresaId,
        operacaoId: d.id,
        vigentes,
        produtos: preparo.produtos,
        hoje,
        motivoEstorno: `Correção do diário da máquina: ${rotulo}`,
        marcar: marcarLinhaDevolvida(tx, cli),
      });
      const movimentos = await baixarLinhas(tx, contexto, {
        empresaId,
        operacaoId: d.id,
        dia: data,
        motivo: `Diário da máquina (${d.tipo === 'abastecimento' ? 'abastecimento' : 'insumos'}): ${rotulo}`,
        campoErro: d.tipo === 'abastecimento' ? 'produto_id' : 'produtos',
        novas,
        preparo,
        gravar: async ({ indice, linha, produto, local, q, movimentoId }) => {
          await tx.diarioMaquinaProduto.create({
            data: {
              cliente_id: cli,
              empresa_id: empresaId,
              diario_maquina_id: d.id,
              servico_id: d.servico_id,
              ordem: indice + 1,
              produto_id: produto.id,
              local_estoque_id: local.id,
              unidade: q.unidade ?? linha.unidade,
              quantidade: linha.quantidade,
              fator: decimalParaBanco(q.fator, CASAS_QUANTIDADE),
              quantidade_estoque: decimalParaBanco(q.quantidadeEstoque, CASAS_QUANTIDADE),
              movimentacao_estoque_id: movimentoId,
            },
            select: { id: true },
          });
        },
      });
      await numerarMovimentos(tx, cli, [...estornos, ...movimentos]);
    }

    const horaInicio = informado(junto.hora_inicio) ? String(junto.hora_inicio) : null;
    const horaFim = informado(junto.hora_fim) ? String(junto.hora_fim) : null;
    let horasDeslocamento = informado(junto.horas_deslocamento) ? String(junto.horas_deslocamento) : null;
    const horasMudaram = entrada.hora_inicio !== undefined || entrada.hora_fim !== undefined;
    if (d.tipo === 'deslocamento' && entrada.horas_deslocamento === undefined && horasMudaram) horasDeslocamento = horaInicio && horaFim ? horasEntre(horaInicio, horaFim) : null;
    const dec = (/** @type {unknown} */ v) => (informado(v) ? String(v) : null);
    await tx.diarioMaquina.update({
      where: { cliente_id_id: { cliente_id: cli, id: d.id } },
      data: {
        data: paraBanco(data),
        hora_inicio: horaInicio,
        hora_fim: horaFim,
        operador_id: operador.id,
        operador_nome: operador.nome,
        implemento_bem_id: implementoId,
        motivo_troca_implemento: textoOuNulo(junto.motivo_troca_implemento, 500),
        horimetro_inicial: dec(junto.horimetro_inicial),
        horimetro_final: dec(junto.horimetro_final),
        horas_deslocamento: horasDeslocamento,
        area_feita: dec(junto.area_feita),
        parou: d.tipo === 'parada' ? true : junto.parou === true,
        motivo_parada: textoOuNulo(junto.motivo_parada, 500),
        observacao: textoOuNulo(junto.observacao, 2000),
        volume_l: dec(junto.volume_l),
        litros: dec(junto.litros),
        destino_implemento_id: destinoId,
        motivo: textoOuNulo(junto.motivo, 500),
        origem_servico_id: origemId,
        leitura: dec(junto.leitura),
        tipo_manutencao: textoOuNulo(junto.tipo_manutencao, 64),
        descricao: textoOuNulo(junto.descricao, 2000),
        horas_parada: dec(junto.horas_parada),
        custo: dec(junto.custo),
      },
      select: { id: true },
    });
    // A troca de implemento corrigida: a máquina do serviço muda só se ainda estiver com o implemento antigo.
    if (d.tipo === 'troca_implemento' && implementoId !== d.implemento_bem_id && ms && ms.implemento_bem_id === d.implemento_bem_id) {
      await tx.maquinaServico.update({ where: { cliente_id_id: { cliente_id: cli, id: ms.id } }, data: { implemento_bem_id: implementoId }, select: { id: true } });
    }
    const salvo = await tx.diarioMaquina.findFirst({ where: { cliente_id: cli, id: d.id }, select: SELECAO_CORRECAO });
    await registrarEvento(contexto, { acao: 'update', entidade: 'DiarioMaquina', entidadeId: d.id, dadosAnteriores: retrato(d), dadosNovos: { corrigido: true, ...retrato(salvo) } }, tx);
    return comoDiarioPublico(salvo);
  };

  if (!entrada.operation_id) return emTransacao(TRANSACAO_LONGA, corpo);
  const operationId = String(entrada.operation_id);
  const r = await emTransacao(
    TRANSACAO_LONGA,
    (tx) =>
      executarComIdempotencia(tx, {
        clienteId: cli,
        operationKey: operationId,
        tipoOperacao: TIPO_DIARIO_CORRIGIR,
        fingerprint: fingerprintDePayload({ diarioId: id, ...entrada, operation_id: undefined }),
        executar: async () => ({ httpStatus: 200, body: await corpo(tx) }),
      }),
    {
      operation_id: {
        erro: () => new AppError('CONCURRENCY_CONFLICT', MENSAGEM_CONFLITO_IDEMPOTENTE),
        conferir: (tx) => tx.operacaoIdempotente.findFirst({ where: { cliente_id: cli, operation_key: operationId, tipo_operacao: TIPO_DIARIO_CORRIGIR }, select: { id: true } }),
      },
    }
  );
  return r.body;
};

/**
 * Excluir o registro do diário: LÓGICO (`excluido_em` e quem excluiu). O que saiu do estoque volta por dentro.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} id
 */
export const excluirDiario = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  await exigirMaquinasServicoNoBanco(prisma, 'id');
  await exigirManutencaoNoBanco(prisma, 'id');
  return emTransacao(TRANSACAO_LONGA, async (tx) => {
    if (await ehAbastecimentoDoDiario(tx, cli, id)) return excluirNoDiario(tx, contexto, id);
    const { d, ms } = await travarELer(tx, cli, id);
    const vigentes = d.produtos ?? [];
    const { linhas, saidas } = await linhasParaRefazer(tx, cli, vigentes);
    await guardarNaLixeira(contexto, tx, {
      entidade: 'DiarioMaquina',
      id: d.id,
      nome: nomeNaLixeira([NOME_DO_TIPO[d.tipo], ms?.bem?.nome, ms?.tipo_atividade_nome, ms?.area_nome], d.data),
      empresaId: d.empresa_id,
      dados: { corpo: { ...corpoDoRegistro(d), maquina_servico_id: d.maquina_servico_id }, linhas, original: { usuario_id: d.usuario_id, createdAt: d.createdAt, saidas } },
    });
    let recalculo = null;
    if (vigentes.length) {
      const servico = await carregarServico(tx, cli, d.servico_id, 'id');
      const { hoje } = await hojeDaEmpresa(tx, cli, d.empresa_id);
      const rotulo = [servico.tipo_atividade_nome, servico.area_nome, ms?.bem?.nome].filter(Boolean).join(' · ');
      const processo = { id: null, empresa_id: d.empresa_id, area_nome: servico.area_nome, modelo_processo_nome: null, avulso: true };
      const etapa = { id: null, ordem: null, tipo_atividade_nome: servico.tipo_atividade_nome, tipoAtividade: { pede_produto: true } };
      const preparo = await prepararEstoque(tx, cli, processo, etapa, [], vigentes);
      const r = await devolverNaExclusao(tx, contexto, cli, {
        empresaId: d.empresa_id,
        operacaoId: d.id,
        vigentes,
        produtos: preparo.produtos,
        hoje,
        motivoEstorno: `Exclusão do registro do diário da máquina: ${rotulo}`,
        ignorar: await estornosDoDiario(tx, cli, d.id),
        marcar: marcarLinhaDevolvida(tx, cli),
      });
      recalculo = r.recalculo;
      await numerarMovimentos(tx, cli, r.estornos);
    }
    await tx.diarioMaquina.update({
      where: { cliente_id_id: { cliente_id: cli, id: d.id } },
      data: { excluido_em: new Date(), excluido_por_id: auth.usuarioId, excluido_por_nome: await nomeDoUsuario(tx, cli, auth) },
      select: { id: true },
    });
    await registrarEvento(
      contexto,
      { acao: 'delete', entidade: 'DiarioMaquina', entidadeId: d.id, dadosAnteriores: retrato(d), dadosNovos: { excluido_logico: true, ...(recalculo ? { recalculo } : {}) } },
      tx
    );
    return { ok: true };
  });
};
