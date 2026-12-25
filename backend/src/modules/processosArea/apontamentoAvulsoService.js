/**
 * ATIVIDADES-G1 — Lançamento AVULSO: a atividade feita num pasto SEM planejamento (sem processo e sem etapa).
 *
 * - Fica na MESMA tabela do lançamento do planejamento (ApontamentoAtividade), com `processo_area_etapa_id` NULO e o
 *   pasto (`area_id`/`area_nome`) e o tipo (`tipo_atividade_id`/`tipo_atividade_nome`) gravados junto. Depende da migration
 *   20261219100000_atividades_avulsa (D-PROD-531). Antes dela, o banco não tem a coluna: a falha de coluna inexistente (P2022)
 *   vira a recusa `avulso_indisponivel`, com frase clara (422), e nada é gravado.
 * - Não há processo nem etapa: não mexe em situação, conclusão nem CONCLUIDO/ABERTO, e o lançamento não tem data limite
 *   nem ordem. Por isso as regras de "terminou" e de ordem não se aplicam.
 * - Produto, máquina e mão de obra: os MESMOS helpers do planejamento (apontamentoAtividadeService/apontamentoRecursos),
 *   com a baixa do estoque pelo motor. Decisão: no avulso, os três são permitidos (o tipo não restringe), porque a tela
 *   avulsa pede o que a pessoa fez. O movimento de estoque diz "Atividade avulsa" (origem `processo_area`, como o resto).
 * - O custo entra no "Custo por pasto" (a mesma conta: produtos + máquinas + mão de obra).
 * - Exclusão LÓGICA (`excluido_em`); as linhas nunca são apagadas. Estorno e recálculo do estoque como no planejamento.
 * - Travas: o próprio avulso (FOR UPDATE, na edição e na exclusão) → Empresa (FOR SHARE, em hojeDaEmpresa) → Bem
 *   (FOR UPDATE) → o estoque (helpers da E1). D-PROD-554: a trava do avulso vem ANTES de ler as linhas em vigor; sem
 *   ela, duas edições ao mesmo tempo liam a mesma lista (vazia, por exemplo) e as duas davam baixa, sem uma estornar a
 *   outra: o estoque saía em dobro. É o papel da trava do processo no planejamento.
 *
 * D-PROD-560 — "Com áreas" ou "Sem áreas":
 * - O avulso é feito num pasto (`area_id`) OU num centro de custo (`centro_custo_id`, ex.: transporte de madeira), um
 *   dos dois. Sem áreas, o centro de custo é desta fazenda e ativo; o nome dele é gravado junto (`centro_custo_nome`) e
 *   não há teto de hectare. O movimento de estoque e a auditoria descrevem o centro de custo no lugar do pasto. A
 *   edição não troca onde (pasto ou centro). O "Custo por pasto" continua só com os lançamentos que têm pasto.
 * - Vários pastos de uma vez (`lancarAvulsoLote`): um avulso por pasto, na mesma transação, com a quantidade, os
 *   produtos, a mão de obra e as horas de cada máquina repartidos pelo tamanho de cada pasto (o último fica com o resto).
 * - Depende da migration 20261221100000_atividades_sem_areas. Antes dela, o "Sem áreas" é a recusa
 *   `avulso_sem_areas_indisponivel` e o resto segue igual, sem ler nem gravar as colunas novas (`semAreasBanco.js`).
 *
 * D-PROD-875 — os campos criados no MAK Studio (`extras`): em vários pastos o valor se repete igual em cada um, nunca é
 * repartido. Quando só eles mudam, a edição grava só eles: nada de pasto, estoque, máquina ou data é lido nem conferido.
 */

import { Prisma } from '@prisma/client';
import { Dec, dec } from '../financeiro/decimalFinanceiro.js';
import { unidadeEstoqueEfetiva } from '../produtos/produtoUnidadesConversao.js';
import { bancoTemSemAreas } from './semAreasBanco.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { AppError, processoAreaInvalido, apontamentoAtividadeNotFound, apontamentoProdutoMovimentoPosterior } from '../../shared/errors/AppError.js';
import { executarComIdempotencia, fingerprintDePayload } from '../../shared/idempotency/operacaoIdempotenteService.js';
import { MENSAGEM_CONFLITO_IDEMPOTENTE, TRANSACAO_LONGA, emTransacao } from '../../shared/prisma/transacaoConcorrente.js';
import { numerarMovimentos } from '../estoqueFisico/estoqueFisicoMotor.js';
import { buscarMovimentoPosterior } from '../estoqueFisico/movimentoPosterior.js';
import { aplicarExclusaoComRecalculo, planejarExclusaoComRecalculo } from '../estoqueRecalculo/estoqueExclusaoRecalculo.js';
import { hojeDaEmpresa } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { buscarNomeDoUsuario, marcarApontamentoExcluido, SELECAO_APONTAMENTO } from './processoAreaRepository.js';
import { comoApontamentoPublico, comoDataPura, paraBanco } from './processoAreaService.js';
import {
  estornarLinhas,
  estornosDoApontamento,
  linhasPedidas,
  lancarLinhas,
  prepararEstoque,
  quantidadeDoCorpo,
  quantidadeGravada,
  retratoDasLinhas,
} from './apontamentoAtividadeService.js';
import {
  exigirMaquinasSemLeituraDepois,
  gravarMaoDeObra,
  gravarMaquinas,
  maoDeObraPedida,
  maquinasPedidas,
  marcarMaoDeObraExcluida,
  marcarMaquinasExcluidas,
  prepararMaoDeObra,
  prepararMaquinas,
  retratoDaMaoDeObra,
  retratoDasMaquinas,
} from './apontamentoRecursos.js';
import { completarComSaidasDoDiario } from './custoDoDiario.js';
import { completarComOperadores, operadorDoLancamento } from './operadorLancamento.js';
import { encerrarServicoAoExcluir } from './servicoAoExcluir.js';
import { exigirDataAteOsRegistros } from './servicoAoMudarData.js';
import { dadosDoApontamento, nomeNaLixeira } from './dadosParaLixeira.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { extrasCrus, extrasParaGravar } from '../../plataforma/porta/camposExtras.js';
import { soCamposCriados } from './camposCriadosDaAtividade.js';
import { TIPO_AVULSO_EDITAR, TIPO_AVULSO_LANCAR, TIPO_AVULSO_LOTE } from './tiposDaAtividade.js';

/** D-PROD-560 — vários pastos de uma vez: de 2 a 20. */
export const PASTOS_POR_LOTE_MAX = 20;
const CASAS = 4;

/** Os campos do avulso além dos do apontamento (o pasto, o tipo e a exclusão). */
const SELECAO_AVULSO_ANTES = Object.freeze({
  ...SELECAO_APONTAMENTO,
  empresa_id: true,
  area_id: true,
  area_nome: true,
  tipo_atividade_id: true,
  tipo_atividade_nome: true,
  excluido_em: true,
});
/** D-PROD-560: com o centro de custo (só depois da migration 20261221100000_atividades_sem_areas). */
const SELECAO_AVULSO = Object.freeze({ ...SELECAO_AVULSO_ANTES, centro_custo_id: true, centro_custo_nome: true });
/** @param {boolean} semAreas o banco já tem as colunas do centro de custo */
const selecaoAvulso = (semAreas) => (semAreas ? SELECAO_AVULSO : SELECAO_AVULSO_ANTES);

/**
 * D-PROD-560 — onde foi feito, como o movimento de estoque e a auditoria descrevem: o nome do pasto ou "Centro de custo X".
 * @param {{area_nome?: string|null, centro_custo_nome?: string|null}} a
 */
const rotuloDoOnde = (a) => a.area_nome ?? (a.centro_custo_nome ? `Centro de custo ${a.centro_custo_nome}` : '');

/** Erro do banco sem a coluna nova (a migration 20261219100000_atividades_avulsa ainda não foi aplicada): recusa clara, nunca 500. @param {unknown} erro */
const tratarIndisponivel = (erro) => {
  if (erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2022') {
    throw processoAreaInvalido('avulso_indisponivel');
  }
  throw erro;
};

/**
 * Roda o comando numa transação longa (as travas do estoque), com recibo de `operation_id` quando há.
 * @param {{operationId: string, tipo: string, payload: Record<string, any>} | null} idempotencia
 * @param {(tx: Prisma.TransactionClient) => Promise<any>} corpo
 * @param {import('../../shared/auth/authContext.js').AuthContext} auth
 */
const executarAvulso = async (auth, idempotencia, corpo) => {
  try {
    if (!idempotencia) return await emTransacao(TRANSACAO_LONGA, corpo);
    const r = await emTransacao(
      TRANSACAO_LONGA,
      (tx) =>
        executarComIdempotencia(tx, {
          clienteId: auth.clienteId,
          operationKey: idempotencia.operationId,
          tipoOperacao: idempotencia.tipo,
          fingerprint: fingerprintDePayload(idempotencia.payload),
          executar: async () => ({ httpStatus: 200, body: await corpo(tx) }),
        }),
      {
        operation_id: {
          erro: () => new AppError('CONCURRENCY_CONFLICT', MENSAGEM_CONFLITO_IDEMPOTENTE),
          conferir: (tx) =>
            tx.operacaoIdempotente.findFirst({
              where: { cliente_id: auth.clienteId, operation_key: idempotencia.operationId, tipo_operacao: idempotencia.tipo },
              select: { id: true },
            }),
        },
      }
    );
    return r.body;
  } catch (erro) {
    return tratarIndisponivel(erro);
  }
};

/**
 * O "processo" e a "etapa" que os helpers do planejamento esperam, sem planejamento: só a fazenda, o pasto e o tipo.
 * As permissões de produto, máquina e mão de obra valem para o avulso (ver o cabeçalho).
 * @param {{empresa_id: string, area_nome: string}} lancamento
 * @param {{nome: string, medido_em?: string}} tipo
 */
const shimDoAvulso = (lancamento, tipo) => ({
  processo: { id: null, empresa_id: lancamento.empresa_id, area_nome: lancamento.area_nome, modelo_processo_nome: null, avulso: true },
  etapa: {
    id: null,
    ordem: null,
    tipo_atividade_nome: tipo.nome,
    tipoAtividade: { pede_produto: true, pede_maquina: true, pede_mao_de_obra: true, medido_em: tipo.medido_em },
  },
});

/**
 * Trava o avulso (FOR UPDATE) para a edição e a exclusão de um mesmo lançamento serem uma de cada vez: a segunda espera
 * a primeira gravar e lê as linhas que ela deixou. Só o avulso (sem etapa) da conta.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} cli @param {string} id
 */
const travarAvulso = async (tx, cli, id) => {
  await tx.$queryRaw`SELECT id FROM "ApontamentoAtividade" WHERE cliente_id = ${cli} AND id = ${id} AND processo_area_etapa_id IS NULL FOR UPDATE`;
};

/**
 * O avulso lido, com o operador e os campos novos de cada máquina (Máquinas do serviço: só quando o banco já os tem).
 * @param {any} tx @param {string} cli @param {string} id @param {boolean} semAreas
 */
const buscarAvulso = async (tx, cli, id, semAreas) => {
  const a = await tx.apontamentoAtividade.findFirst({ where: { cliente_id: cli, id, processo_area_etapa_id: null }, select: selecaoAvulso(semAreas) });
  await completarComOperadores(tx, cli, [a]);
  await completarComSaidasDoDiario(tx, cli, [a]);
  return a;
};

/** O lançamento avulso no formato da API (o custo sai dele; a rota corta os valores sem "ver custos"). @param {Record<string, any>} a */
export const comoAvulsoPublico = (a) => ({
  ...comoApontamentoPublico(a),
  empresa_id: a.empresa_id,
  avulso: true,
  area_id: a.area_id ?? null,
  area_nome: a.area_nome ?? null,
  // D-PROD-560: "Sem áreas" — o centro de custo no lugar do pasto (nulos com pasto e no banco antes da migration).
  centro_custo_id: a.centro_custo_id ?? null,
  centro_custo_nome: a.centro_custo_nome ?? null,
  sem_areas: !a.area_id && Boolean(a.centro_custo_id),
  tipo_atividade_id: a.tipo_atividade_id,
  tipo_atividade_nome: a.tipo_atividade_nome,
});

/** @param {any} tx @param {string} cli @param {string} empresaId @param {string} areaId */
const carregarPasto = async (tx, cli, empresaId, areaId) => {
  const area = await tx.areaPastagem.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id: areaId }, select: { id: true, nome: true, ativo: true, tamanho_hectares: true } });
  if (!area) throw processoAreaInvalido('avulso_area_nao_encontrada');
  if (!area.ativo) throw processoAreaInvalido('avulso_area_inativa');
  return area;
};

/** @param {any} tx @param {string} cli @param {string} tipoId */
const carregarTipo = async (tx, cli, tipoId) => {
  const tipo = await tx.tipoAtividade.findFirst({ where: { cliente_id: cli, id: tipoId }, select: { id: true, nome: true, ativo: true, medido_em: true } });
  if (!tipo) throw processoAreaInvalido('avulso_tipo_nao_encontrado');
  if (!tipo.ativo) throw processoAreaInvalido('tipo_inativo');
  return tipo;
};

/**
 * D-PROD-560 — o centro de custo do "Sem áreas": desta fazenda (o de outra fazenda é "não encontrado", sem oráculo) e ativo.
 * @param {any} tx @param {string} cli @param {string} empresaId @param {string} centroId
 */
const carregarCentroCusto = async (tx, cli, empresaId, centroId) => {
  const centro = await tx.centroCusto.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id: centroId }, select: { id: true, nome: true, ativo: true } });
  if (!centro) throw processoAreaInvalido('avulso_centro_custo_nao_encontrado');
  if (!centro.ativo) throw processoAreaInvalido('avulso_centro_custo_inativo');
  return centro;
};

/** @param {unknown} v */
const informado = (v) => v !== undefined && v !== null && v !== '';

/**
 * Data não futura (na fazenda) e, quando a quantidade vem (D-PROD-531: é opcional, nula = não informada), maior que
 * zero e, em hectare, no máximo o tamanho do pasto.
 * @param {{hoje: string, data: string, quantidade: number|null, medidoEm: string, tamanhoHa: number}} p
 */
const validarAvulso = ({ hoje, data, quantidade, medidoEm, tamanhoHa }) => {
  if (data > hoje) throw processoAreaInvalido('data_futura', { data, hoje });
  if (quantidade === null) return;
  if (!Number.isFinite(quantidade) || quantidade <= 0) throw processoAreaInvalido('quantidade_invalida');
  if (medidoEm === 'HA' && quantidade > tamanhoHa + 1e-9) {
    throw processoAreaInvalido('avulso_quantidade_passou_area', { quantidade: String(quantidade), tamanho_ha: String(tamanhoHa) });
  }
};

/** @param {unknown} lista */
const temLinhas = (lista) => Array.isArray(lista) && lista.length > 0;

/**
 * Lançar um avulso: pasto (ou, D-PROD-560, centro de custo) + tipo + data, a quantidade opcional (D-PROD-531), com
 * produtos, máquinas e mão de obra opcionais.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{empresa_id: string, area_id?: string|null, centro_custo_id?: string|null, tipo_atividade_id: string, data: string, quantidade?: number|null, observacao?: string|null, produtos?: any[], maquinas?: any[], mao_de_obra?: any[], operation_id?: string, operador_id?: string|null, operador_nome?: string|null}} entrada
 * @param {import('./dadosParaLixeira.js').Restauracao|null} [restauracao] D-PROD-730: a volta da lixeira
 */
export const lancarAvulso = async (contexto, entrada, restauracao = null) => {
  const auth = exigirAuthContext(contexto?.auth);
  const comArea = informado(entrada.area_id);
  if (comArea === informado(entrada.centro_custo_id)) throw processoAreaInvalido('avulso_onde_invalido');
  if ((temLinhas(entrada.produtos) || temLinhas(entrada.maquinas) || temLinhas(entrada.mao_de_obra)) && !entrada.operation_id) {
    throw processoAreaInvalido('operation_id_obrigatorio');
  }
  const idempotencia = entrada.operation_id
    ? { operationId: String(entrada.operation_id), tipo: TIPO_AVULSO_LANCAR, payload: { avulso: true, ...entrada, operation_id: undefined } }
    : null;
  return executarAvulso(auth, idempotencia, async (tx) => {
    const cli = auth.clienteId;
    const empresaId = String(entrada.empresa_id);
    const semAreas = await bancoTemSemAreas(tx);
    if (!comArea && !semAreas) throw processoAreaInvalido('avulso_sem_areas_indisponivel');
    const { hoje } = await hojeDaEmpresa(tx, cli, empresaId);
    const area = comArea ? await carregarPasto(tx, cli, empresaId, String(entrada.area_id)) : null;
    const centro = comArea ? null : await carregarCentroCusto(tx, cli, empresaId, String(entrada.centro_custo_id));
    const tipo = await carregarTipo(tx, cli, String(entrada.tipo_atividade_id));
    const medidoEm = tipo.medido_em || 'HA';
    const quantidade = quantidadeDoCorpo(entrada.quantidade);
    const data = entrada.data;
    // Sem áreas não há teto de hectare.
    validarAvulso({ hoje, data, quantidade, medidoEm, tamanhoHa: area ? Number(area.tamanho_hectares) : Number.POSITIVE_INFINITY });

    const lancamento = { empresa_id: empresaId, area_nome: rotuloDoOnde({ area_nome: area?.nome ?? null, centro_custo_nome: centro?.nome ?? null }) };
    const { processo, etapa } = shimDoAvulso(lancamento, tipo);
    const novas = linhasPedidas(etapa, entrada.produtos);
    const maquinas = maquinasPedidas(etapa, entrada.maquinas);
    const maoObra = maoDeObraPedida(etapa, entrada.mao_de_obra);
    // As máquinas (trava os bens) e a mão de obra são conferidas antes de gravar qualquer coisa.
    const linhasMaquina = await prepararMaquinas(tx, cli, processo, etapa, data, maquinas);
    const linhasMaoObra = await prepararMaoDeObra(tx, cli, processo, etapa, maoObra);
    // Máquinas do serviço: o operador do lançamento (opcional; as colunas só vão quando ele vem).
    const operador = await operadorDoLancamento(tx, cli, empresaId, entrada);
    const extras = await extrasParaGravar(tx, contexto, 'atividade', entrada, { empresa_id: empresaId });

    const usuario = await buscarNomeDoUsuario(tx, cli, auth.usuarioId);
    const nome = String(usuario?.nome || usuario?.login || auth.login || auth.usuarioId).trim().slice(0, 255);
    const observacao = typeof entrada.observacao === 'string' && entrada.observacao.trim() ? entrada.observacao.trim().toUpperCase() : null;
    const { id } = await tx.apontamentoAtividade.create({
      data: {
        cliente_id: cli,
        empresa_id: empresaId,
        processo_area_etapa_id: null,
        area_id: area?.id ?? null,
        area_nome: area?.nome ?? null,
        // D-PROD-560: as colunas do centro de custo só vão quando o banco já as tem (o avulso com pasto no banco antigo segue igual).
        ...(centro ? { centro_custo_id: centro.id, centro_custo_nome: centro.nome } : {}),
        tipo_atividade_id: tipo.id,
        tipo_atividade_nome: tipo.nome,
        data: paraBanco(data),
        quantidade,
        medido_em: medidoEm,
        concluiu_etapa: false,
        observacao,
        usuario_id: auth.usuarioId,
        usuario_nome: nome,
        ...operador,
        ...extras.dados,
      },
      select: { id: true },
    });
    const alvo = { cli, empresaId, apontamentoId: id };
    await gravarMaquinas(tx, alvo, linhasMaquina);
    await gravarMaoDeObra(tx, alvo, linhasMaoObra);
    if (novas.length) {
      const preparo = await prepararEstoque(tx, cli, processo, etapa, novas, []);
      const movimentos = await lancarLinhas(tx, contexto, cli, { processo, etapa, apontamentoId: id, dia: data, novas, preparo });
      await numerarMovimentos(tx, cli, movimentos);
    }
    await restauracao?.aoGravar(tx, id);
    await registrarEvento(
      contexto,
      {
        acao: 'create',
        entidade: 'ApontamentoAtividade',
        entidadeId: id,
        dadosNovos: {
          avulso: true,
          ...(centro ? { sem_areas: true, centro_custo_id: centro.id, centro_custo_nome: centro.nome } : { area_id: area?.id }),
          tipo_atividade_id: tipo.id,
          data,
          quantidade,
          medido_em: medidoEm,
          ...(operador.operador_id ? { operador_id: operador.operador_id } : {}),
          ...(novas.length ? { produtos: retratoDasLinhas(novas) } : {}),
          ...(linhasMaquina.length ? { maquinas: retratoDasMaquinas(linhasMaquina) } : {}),
          ...(linhasMaoObra.length ? { mao_de_obra: retratoDaMaoDeObra(linhasMaoObra) } : {}),
          ...extras.depois,
        },
      },
      tx
    );
    return comoAvulsoPublico(await buscarAvulso(tx, cli, id, semAreas));
  });
};

/**
 * Editar um avulso: data, quantidade, observação e, se vierem, a lista inteira de produtos, máquinas ou mão de obra.
 * Mesmas regras do planejamento (estorno e nova saída; "só o último" para máquina; data não muda com produto/máquina
 * sem trocar a lista).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} apontamentoId
 * @param {Record<string, any>} entrada
 */
export const editarAvulso = async (contexto, apontamentoId, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const trocaProdutos = Array.isArray(entrada.produtos);
  const trocaMaquinas = Array.isArray(entrada.maquinas);
  const trocaMaoObra = Array.isArray(entrada.mao_de_obra);
  if ((trocaProdutos || trocaMaquinas || trocaMaoObra) && !entrada.operation_id) throw processoAreaInvalido('operation_id_obrigatorio');
  const idempotencia = entrada.operation_id
    ? { operationId: String(entrada.operation_id), tipo: TIPO_AVULSO_EDITAR, payload: { apontamentoId, ...entrada, operation_id: undefined } }
    : null;
  return executarAvulso(auth, idempotencia, async (tx) => {
    const cli = auth.clienteId;
    const semAreas = await bancoTemSemAreas(tx);
    await travarAvulso(tx, cli, apontamentoId);
    const apontamento = /** @type {Record<string, any> | null} */ (await buscarAvulso(tx, cli, apontamentoId, semAreas));
    if (!apontamento || apontamento.excluido_em) throw apontamentoAtividadeNotFound();
    const extras = await extrasParaGravar(tx, contexto, 'atividade', entrada, { id: apontamento.id, empresa_id: apontamento.empresa_id });
    if (soCamposCriados(entrada)) {
      if (Object.keys(extras.dados).length) {
        await tx.apontamentoAtividade.update({ where: { cliente_id_id: { cliente_id: cli, id: apontamento.id } }, data: extras.dados, select: { id: true } });
        await registrarEvento(contexto, { acao: 'update', entidade: 'ApontamentoAtividade', entidadeId: apontamento.id, dadosAnteriores: { avulso: true, ...extras.antes }, dadosNovos: { avulso: true, ...extras.depois } }, tx);
      }
      return comoAvulsoPublico(apontamento);
    }
    const tipo = await tx.tipoAtividade.findFirst({ where: { cliente_id: cli, id: apontamento.tipo_atividade_id }, select: { id: true, nome: true, medido_em: true } });
    if (!tipo) throw processoAreaInvalido('avulso_tipo_nao_encontrado');
    const onde = rotuloDoOnde(apontamento);
    const { processo, etapa } = shimDoAvulso({ empresa_id: apontamento.empresa_id, area_nome: onde }, { ...tipo, medido_em: apontamento.medido_em });

    const vigentes = apontamento.produtos ?? [];
    const vigentesMaquina = apontamento.maquinas ?? [];
    const novas = trocaProdutos ? linhasPedidas(etapa, entrada.produtos) : [];
    const maquinas = trocaMaquinas ? maquinasPedidas(etapa, entrada.maquinas) : [];
    const maoObra = trocaMaoObra ? maoDeObraPedida(etapa, entrada.mao_de_obra) : [];
    const { hoje } = await hojeDaEmpresa(tx, cli, apontamento.empresa_id);
    // D-PROD-560: sem áreas (centro de custo) não há teto de hectare.
    const area = apontamento.area_id ? await tx.areaPastagem.findFirst({ where: { cliente_id: cli, id: apontamento.area_id }, select: { tamanho_hectares: true } }) : null;
    const tamanhoHa = apontamento.area_id ? Number(area?.tamanho_hectares ?? 0) : Number.POSITIVE_INFINITY;
    const data = entrada.data ?? comoDataPura(apontamento.data);
    // D-PROD-531: `quantidade: null` apaga a área informada; ausente, fica a gravada (que pode ser nula).
    const quantidade = entrada.quantidade !== undefined ? quantidadeDoCorpo(entrada.quantidade) : quantidadeGravada(apontamento.quantidade);
    validarAvulso({ hoje, data, quantidade, medidoEm: apontamento.medido_em, tamanhoHa });
    await exigirDataAteOsRegistros(tx, cli, apontamento.id, comoDataPura(apontamento.data), data);
    if (!trocaProdutos && vigentes.length && data !== comoDataPura(apontamento.data)) {
      throw processoAreaInvalido('data_com_produto');
    }
    if (!trocaMaquinas && vigentesMaquina.length && data !== comoDataPura(apontamento.data)) {
      throw processoAreaInvalido('data_com_maquina');
    }

    let linhasMaquina = [];
    if (trocaMaquinas) {
      await exigirMaquinasSemLeituraDepois(tx, cli, processo, vigentesMaquina);
      linhasMaquina = await prepararMaquinas(tx, cli, processo, etapa, data, maquinas, vigentesMaquina.map((l) => l.id));
    }
    const linhasMaoObra = trocaMaoObra ? await prepararMaoDeObra(tx, cli, processo, etapa, maoObra) : [];
    // Máquinas do serviço: o operador muda só quando vem (`null` tira).
    const operador = await operadorDoLancamento(tx, cli, apontamento.empresa_id, entrada, { edicao: true });

    /** @type {Record<string, any>} */
    const campos = { data: paraBanco(data), quantidade, ...operador, ...extras.dados };
    if (entrada.observacao !== undefined) {
      campos.observacao = typeof entrada.observacao === 'string' && entrada.observacao.trim() ? entrada.observacao.trim().toUpperCase() : null;
    }
    await tx.apontamentoAtividade.update({ where: { cliente_id_id: { cliente_id: cli, id: apontamento.id } }, data: campos, select: { id: true } });
    const alvo = { cli, empresaId: apontamento.empresa_id, apontamentoId: apontamento.id };
    if (trocaMaquinas) {
      await marcarMaquinasExcluidas(tx, cli, apontamento.id);
      await gravarMaquinas(tx, alvo, linhasMaquina);
    }
    if (trocaMaoObra) {
      await marcarMaoDeObraExcluida(tx, cli, apontamento.id);
      await gravarMaoDeObra(tx, alvo, linhasMaoObra);
    }

    if (trocaProdutos && (vigentes.length || novas.length)) {
      const preparo = await prepararEstoque(tx, cli, processo, etapa, novas, vigentes);
      // "Nada mexeu depois" em cada linha em vigor, sob a trava dos produtos (a regra da saída manual).
      const ignorar = await estornosDoApontamento(tx, cli, apontamento.id);
      for (const linha of vigentes) {
        const [original] = /** @type {any[]} */ (
          await tx.$queryRaw`SELECT id, numero_movimentacao, "createdAt" FROM "MovimentacaoEstoque" WHERE cliente_id = ${cli} AND id = ${linha.movimentacao_estoque_id}`
        );
        const depois = await buscarMovimentoPosterior(tx, cli, {
          empresaId: apontamento.empresa_id,
          produtoId: linha.produto_id,
          locais: [linha.local_estoque_id],
          ignorarIds: [original.id, ...ignorar],
          desde: { createdAt: original.createdAt, numero: original.numero_movimentacao },
        });
        if (depois) {
          throw apontamentoProdutoMovimentoPosterior({ linha: linha.ordem, produto_id: linha.produto_id, local_estoque_id: linha.local_estoque_id, movimento_numero: depois.numero_movimentacao });
        }
      }
      const estornos = await estornarLinhas(tx, contexto, cli, {
        processo,
        apontamentoId: apontamento.id,
        vigentes,
        produtos: preparo.produtos,
        hoje,
        motivoEstorno: `Edição da atividade avulsa: ${onde}`.slice(0, 255),
      });
      const movimentos = await lancarLinhas(tx, contexto, cli, { processo, etapa, apontamentoId: apontamento.id, dia: data, novas, preparo });
      await numerarMovimentos(tx, cli, [...estornos, ...movimentos]);
    }

    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: 'ApontamentoAtividade',
        entidadeId: apontamento.id,
        dadosAnteriores: {
          avulso: true,
          data: comoDataPura(apontamento.data),
          quantidade: quantidadeGravada(apontamento.quantidade),
          ...(vigentes.length ? { produtos: retratoDasLinhas(vigentes) } : {}),
          ...extras.antes,
        },
        dadosNovos: {
          avulso: true,
          data,
          quantidade,
          ...('operador_id' in operador ? { operador_id: operador.operador_id } : {}),
          ...(trocaProdutos ? { produtos: retratoDasLinhas(novas) } : {}),
          ...extras.depois,
        },
      },
      tx
    );
    return comoAvulsoPublico(await buscarAvulso(tx, cli, apontamento.id, semAreas));
  });
};

/**
 * Excluir um avulso: LÓGICO (`excluido_em`). Os produtos são estornados pelo mesmo caminho do planejamento (com
 * recálculo quando há movimento depois); máquinas e mão de obra são marcadas como excluídas.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} apontamentoId
 */
export const excluirAvulso = async (contexto, apontamentoId) => {
  const auth = exigirAuthContext(contexto?.auth);
  return executarAvulso(auth, null, async (tx) => {
    const cli = auth.clienteId;
    const semAreas = await bancoTemSemAreas(tx);
    await travarAvulso(tx, cli, apontamentoId);
    const apontamento = /** @type {Record<string, any> | null} */ (await buscarAvulso(tx, cli, apontamentoId, semAreas));
    if (!apontamento || apontamento.excluido_em) throw apontamentoAtividadeNotFound();
    // D-PROD-700: com registro em vigor no diário da máquina, recusa; sem ele, as máquinas saem do serviço.
    const { maquinasEncerradas } = await encerrarServicoAoExcluir(tx, cli, apontamento.id);
    const tipo = await tx.tipoAtividade.findFirst({ where: { cliente_id: cli, id: apontamento.tipo_atividade_id }, select: { id: true, nome: true, medido_em: true } });
    const onde = rotuloDoOnde(apontamento);
    const { processo, etapa } = shimDoAvulso({ empresa_id: apontamento.empresa_id, area_nome: onde }, { nome: tipo?.nome ?? apontamento.tipo_atividade_nome, medido_em: apontamento.medido_em });
    const vigentes = apontamento.produtos ?? [];
    const vigentesMaquina = apontamento.maquinas ?? [];
    const vigentesMaoObra = apontamento.maoObra ?? [];
    const extras = await extrasCrus(tx, 'atividade', { clienteId: cli, id: apontamento.id });
    await guardarNaLixeira(contexto, tx, {
      entidade: 'ApontamentoAtividade',
      id: apontamento.id,
      nome: nomeNaLixeira([apontamento.tipo_atividade_nome, onde], apontamento.data),
      empresaId: apontamento.empresa_id,
      dados: await dadosDoApontamento(tx, cli, apontamento, {
        onde: { empresa_id: apontamento.empresa_id, area_id: apontamento.area_id, centro_custo_id: apontamento.centro_custo_id ?? null, tipo_atividade_id: apontamento.tipo_atividade_id },
        maquinasEncerradas,
      }),
      ...(extras ? { copias: { extras } } : {}),
    });
    if (vigentesMaquina.length) {
      await hojeDaEmpresa(tx, cli, apontamento.empresa_id); // Empresa FOR SHARE antes do Bem (a ordem do abastecimento)
      await exigirMaquinasSemLeituraDepois(tx, cli, processo, vigentesMaquina);
    }
    let recalculo = null;
    if (vigentes.length) {
      const { hoje } = await hojeDaEmpresa(tx, cli, apontamento.empresa_id);
      const preparo = await prepararEstoque(tx, cli, processo, etapa, [], vigentes);
      const planos = await planejarExclusaoComRecalculo(tx, cli, {
        empresaId: apontamento.empresa_id,
        movimentos: vigentes.map((l) => ({ id: l.movimentacao_estoque_id, produtoId: l.produto_id, localId: l.local_estoque_id })),
        ignorarIds: await estornosDoApontamento(tx, cli, apontamento.id),
      });
      const motivoEstorno = `Exclusão da atividade avulsa: ${onde}`.slice(0, 255);
      const estornos = await estornarLinhas(tx, contexto, cli, { processo, apontamentoId: apontamento.id, vigentes, produtos: preparo.produtos, hoje, motivoEstorno });
      recalculo = planos.length
        ? await aplicarExclusaoComRecalculo(tx, contexto, planos, {
            empresaId: apontamento.empresa_id,
            motivo: motivoEstorno,
            origem: 'processo_area',
            estornos: new Map(vigentes.map((l, k) => [l.movimentacao_estoque_id, estornos[k]])),
          })
        : null;
      await numerarMovimentos(tx, cli, estornos);
    }
    await marcarMaquinasExcluidas(tx, cli, apontamento.id);
    await marcarMaoDeObraExcluida(tx, cli, apontamento.id);
    await marcarApontamentoExcluido(tx, cli, apontamento.id);
    await registrarEvento(
      contexto,
      {
        acao: 'delete',
        entidade: 'ApontamentoAtividade',
        entidadeId: apontamento.id,
        dadosAnteriores: {
          avulso: true,
          data: comoDataPura(apontamento.data),
          quantidade: quantidadeGravada(apontamento.quantidade),
          ...(vigentes.length ? { produtos: retratoDasLinhas(vigentes) } : {}),
          ...(vigentesMaquina.length ? { maquinas: retratoDasMaquinas(vigentesMaquina) } : {}),
          ...(vigentesMaoObra.length ? { mao_de_obra: retratoDaMaoDeObra(vigentesMaoObra) } : {}),
        },
        dadosNovos: { excluido_logico: true, ...(recalculo ? { recalculo } : {}), ...(maquinasEncerradas.length ? { maquinas_encerradas: maquinasEncerradas } : {}) },
      },
      tx
    );
    return { ok: true };
  });
};

/**
 * Lista dos avulsos ativos da fazenda, com filtros opcionais (pasto, tipo, período, máquina e funcionário). Sem o
 * custo ser cortado aqui: a rota corta os valores (ver "ver custos").
 * D-PROD-560: vêm também os "Sem áreas"; `onde` = `com_areas` (só com pasto) ou `sem_areas` (só com centro de custo);
 * sem `onde`, todos.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{empresa_id: string, area_id?: string, tipo_atividade_id?: string, de?: string, ate?: string, bem_id?: string, parceiro_id?: string, onde?: 'com_areas'|'sem_areas'}} filtros
 */
export const listarAvulsos = async (contexto, filtros) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  /** @type {Record<string, any>} */
  const where = { cliente_id: cli, empresa_id: String(filtros.empresa_id), processo_area_etapa_id: null, excluido_em: null };
  if (filtros.onde === 'sem_areas') {
    // Um pasto escolhido com "Sem áreas" não acha nada.
    if (filtros.area_id) return [];
    where.area_id = null;
  } else if (filtros.area_id) {
    where.area_id = String(filtros.area_id);
  } else if (filtros.onde === 'com_areas') {
    where.area_id = { not: null };
  }
  if (filtros.tipo_atividade_id) where.tipo_atividade_id = String(filtros.tipo_atividade_id);
  if (filtros.de || filtros.ate) where.data = { ...(filtros.de ? { gte: paraBanco(filtros.de) } : {}), ...(filtros.ate ? { lte: paraBanco(filtros.ate) } : {}) };
  if (filtros.bem_id) where.maquinas = { some: { bem_id: String(filtros.bem_id), excluido_em: null } };
  if (filtros.parceiro_id) where.maoObra = { some: { parceiro_id: String(filtros.parceiro_id), excluido_em: null } };
  try {
    const semAreas = await bancoTemSemAreas(prisma);
    const linhas = await prisma.apontamentoAtividade.findMany({
      where,
      select: selecaoAvulso(semAreas),
      orderBy: [{ data: 'desc' }, { createdAt: 'desc' }],
    });
    await completarComOperadores(prisma, cli, linhas);
    await completarComSaidasDoDiario(prisma, cli, linhas);
    return linhas.map(comoAvulsoPublico);
  } catch (erro) {
    return tratarIndisponivel(erro);
  }
};

/**
 * D-PROD-560 — reparte `total` pelos `pesos` (o tamanho de cada pasto), em 4 casas: cada parte é cortada para baixo e
 * a última fica com o resto, então a soma é exatamente o total e nenhuma parte fica negativa.
 * @param {InstanceType<typeof Dec>} total @param {Array<InstanceType<typeof Dec>>} pesos
 * @returns {Array<InstanceType<typeof Dec>>}
 */
export const repartir = (total, pesos) => {
  const soma = pesos.reduce((t, p) => t.plus(p), new Dec(0));
  let usado = new Dec(0);
  return pesos.map((p, i) => {
    if (i === pesos.length - 1) return total.minus(usado);
    const parte = total.times(p).dividedBy(soma).toDecimalPlaces(CASAS, Dec.ROUND_DOWN);
    usado = usado.plus(parte);
    return parte;
  });
};

/**
 * D-PROD-560 — como `repartir`, mas nenhuma parte passa do seu limite (a quantidade em ha não passa do tamanho do
 * pasto). O que o último pasto teria a mais volta, de trás para frente, para os pastos com folga; a soma continua
 * igual ao total (quem chama já conferiu que o total não passa da soma dos limites).
 * @param {InstanceType<typeof Dec>} total @param {Array<InstanceType<typeof Dec>>} pesos @param {Array<InstanceType<typeof Dec>>} limites
 */
export const repartirAte = (total, pesos, limites) => {
  const partes = repartir(total, pesos);
  let sobra = new Dec(0);
  for (let i = partes.length - 1; i >= 0; i -= 1) {
    if (partes[i].gt(limites[i])) {
      sobra = sobra.plus(partes[i].minus(limites[i]));
      partes[i] = limites[i];
    }
  }
  for (let i = partes.length - 1; i >= 0 && sobra.gt(0); i -= 1) {
    const folga = limites[i].minus(partes[i]);
    if (!folga.gt(0)) continue;
    const vai = Dec.min(folga, sobra);
    partes[i] = partes[i].plus(vai);
    sobra = sobra.minus(vai);
  }
  return partes;
};

/**
 * D-PROD-560 — lançar a mesma atividade em vários pastos de uma vez (2 a 20): um avulso por pasto, na MESMA transação
 * (se um pasto falhar, nada é gravado), com o recibo do `operation_id`. O que vem é o TOTAL e é repartido pelo tamanho
 * de cada pasto (`repartir`), na ordem de `area_ids`:
 * - a quantidade (em ha, a soma não passa da soma dos pastos);
 * - cada produto, na unidade de ESTOQUE (o lote sai pelo vencimento mais próximo: lote escolhido à mão é recusado);
 * - cada mão de obra (horas ou diárias);
 * - cada máquina com horas: as leituras em sequência (o 1º pasto de inicial até inicial + uso × parte, o 2º daí em
 *   diante…; o último termina na final); a máquina sem horas vai sem leitura em cada pasto. As regras da máquina (a
 *   inicial, a posterior, o salto) são conferidas uma vez, sobre o total;
 * - Máquinas do serviço: a área feita de cada máquina, como a quantidade (até a soma dos pastos, nenhum pasto passa do
 *   próprio tamanho); o operador do lançamento e o operador e o serviço de cada máquina valem para todos os pastos.
 * Uma parte que dê zero (pasto muito pequeno) não leva aquela linha. Pasto sem tamanho é recusado.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{empresa_id: string, area_ids: string[], tipo_atividade_id: string, data: string, quantidade?: number|null, observacao?: string|null, produtos?: any[], maquinas?: any[], mao_de_obra?: any[], operation_id: string, operador_id?: string|null, operador_nome?: string|null}} entrada
 */
export const lancarAvulsoLote = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const areaIds = (Array.isArray(entrada.area_ids) ? entrada.area_ids : []).map(String);
  if (new Set(areaIds).size !== areaIds.length) throw processoAreaInvalido('avulso_areas_repetidas');
  if (areaIds.length < 2 || areaIds.length > PASTOS_POR_LOTE_MAX) throw processoAreaInvalido('avulso_onde_invalido');
  if ((Array.isArray(entrada.produtos) ? entrada.produtos : []).some((l) => l && l.lotes !== undefined && l.lotes !== null)) {
    throw processoAreaInvalido('lote_manual_varios_pastos');
  }
  if (!entrada.operation_id) throw processoAreaInvalido('operation_id_obrigatorio');
  const idempotencia = { operationId: String(entrada.operation_id), tipo: TIPO_AVULSO_LOTE, payload: { avulso_lote: true, ...entrada, operation_id: undefined } };
  return executarAvulso(auth, idempotencia, async (tx) => {
    const cli = auth.clienteId;
    const empresaId = String(entrada.empresa_id);
    const semAreas = await bancoTemSemAreas(tx);
    const { hoje } = await hojeDaEmpresa(tx, cli, empresaId);
    const pastos = [];
    for (const areaId of areaIds) {
      const area = await carregarPasto(tx, cli, empresaId, areaId);
      if (!(Number(area.tamanho_hectares) > 0)) throw processoAreaInvalido('avulso_area_sem_tamanho', { area: area.nome, area_id: area.id });
      pastos.push(area);
    }
    const tipo = await carregarTipo(tx, cli, String(entrada.tipo_atividade_id));
    const medidoEm = tipo.medido_em || 'HA';
    const data = entrada.data;
    const quantidade = quantidadeDoCorpo(entrada.quantidade);
    const pesos = pastos.map((a) => dec(a.tamanho_hectares));
    const somaHa = pesos.reduce((t, p) => t.plus(p), new Dec(0));
    validarAvulso({ hoje, data, quantidade, medidoEm, tamanhoHa: Number.POSITIVE_INFINITY });
    if (quantidade !== null && medidoEm === 'HA' && dec(String(quantidade)).gt(somaHa)) {
      throw processoAreaInvalido('avulso_quantidade_passou_areas', { quantidade: String(quantidade), tamanho_ha: somaHa.toFixed(CASAS) });
    }

    // O total é conferido uma vez (o tipo, o estoque, as máquinas e a mão de obra), antes de gravar qualquer coisa.
    const { processo: processoTotal, etapa } = shimDoAvulso({ empresa_id: empresaId, area_nome: pastos.map((a) => a.nome).join(', ') }, tipo);
    const novas = linhasPedidas(etapa, entrada.produtos);
    const maquinas = maquinasPedidas(etapa, entrada.maquinas);
    const maoObra = maoDeObraPedida(etapa, entrada.mao_de_obra);
    const linhasMaquina = await prepararMaquinas(tx, cli, processoTotal, etapa, data, maquinas);
    const linhasMaoObra = await prepararMaoDeObra(tx, cli, processoTotal, etapa, maoObra);
    // Máquinas do serviço: o mesmo operador em todos os pastos.
    const operador = await operadorDoLancamento(tx, cli, empresaId, entrada);
    // D-PROD-875: conferidos uma vez, e o mesmo valor vai em cada pasto.
    const extras = await extrasParaGravar(tx, contexto, 'atividade', entrada, { empresa_id: empresaId });
    const preparoTotal = novas.length ? await prepararEstoque(tx, cli, processoTotal, etapa, novas, []) : null;

    // As partes de cada pasto.
    const partesQuantidade = quantidade === null ? null : medidoEm === 'HA' ? repartirAte(dec(String(quantidade)), pesos, pesos) : repartir(dec(String(quantidade)), pesos);
    const partesProduto = novas.map((_, i) => repartir(dec(/** @type {any} */ (preparoTotal).quantidades[i].quantidadeEstoque), pesos));
    const partesMaoObra = linhasMaoObra.map((l) => repartir(dec(l.quantidade), pesos));
    const partesMaquina = linhasMaquina.map((l) => (l.uso === null ? null : repartir(dec(l.uso), pesos)));
    const cursores = linhasMaquina.map((l) => (l.leitura_inicial === null ? null : dec(l.leitura_inicial)));
    // Máquinas do serviço: a área feita pela máquina é repartida como a quantidade, pelo tamanho de cada pasto; até a
    // soma dos pastos, nenhum pasto recebe mais que o próprio tamanho.
    const partesAreaFeita = linhasMaquina.map((/** @type {Record<string, any>} */ l) => {
      if (l.area_feita === null || l.area_feita === undefined) return null;
      const total = dec(l.area_feita);
      return total.lte(somaHa) ? repartirAte(total, pesos, pesos) : repartir(total, pesos);
    });

    const usuario = await buscarNomeDoUsuario(tx, cli, auth.usuarioId);
    const nome = String(usuario?.nome || usuario?.login || auth.login || auth.usuarioId).trim().slice(0, 255);
    const observacao = typeof entrada.observacao === 'string' && entrada.observacao.trim() ? entrada.observacao.trim().toUpperCase() : null;
    const movimentos = [];
    const ids = [];
    for (const [k, area] of pastos.entries()) {
      const qtd = partesQuantidade && partesQuantidade[k].gt(0) ? Number(partesQuantidade[k].toFixed(CASAS)) : null;
      const maquinasDoPasto = linhasMaquina.map((l, j) => {
        const feita = partesAreaFeita[j] ? { area_feita: /** @type {Array<InstanceType<typeof Dec>>} */ (partesAreaFeita[j])[k].toFixed(CASAS) } : {};
        const parte = partesMaquina[j]?.[k];
        if (!parte || !parte.gt(0)) return { ...l, ...feita, leitura_inicial: null, leitura_final: null, uso: null };
        const inicial = /** @type {InstanceType<typeof Dec>} */ (cursores[j]);
        const final = inicial.plus(parte);
        cursores[j] = final;
        return { ...l, ...feita, leitura_inicial: inicial.toFixed(CASAS), leitura_final: final.toFixed(CASAS), uso: parte.toFixed(CASAS) };
      });
      // A máquina sem horas no banco antes da migration: a parte zero não tem como ir sem leitura.
      if (!semAreas && maquinasDoPasto.some((l) => l.leitura_final === null)) throw processoAreaInvalido('maquina_sem_horas_indisponivel');
      const maoObraDoPasto = linhasMaoObra
        .map((l, j) => ({ ...l, quantidade: partesMaoObra[j][k].toFixed(CASAS) }))
        .filter((l) => dec(l.quantidade).gt(0))
        .map((l, j) => ({ ...l, ordem: j + 1 }));
      const novasDoPasto = novas
        .map((l, j) => ({
          produto_id: l.produto_id,
          local_estoque_id: l.local_estoque_id,
          unidade: unidadeEstoqueEfetiva(/** @type {any} */ (preparoTotal).produtos.get(l.produto_id)),
          quantidade: partesProduto[j][k].toFixed(CASAS),
        }))
        .filter((l) => dec(l.quantidade).gt(0));

      const { processo } = shimDoAvulso({ empresa_id: empresaId, area_nome: area.nome }, tipo);
      const { id } = await tx.apontamentoAtividade.create({
        data: {
          cliente_id: cli,
          empresa_id: empresaId,
          processo_area_etapa_id: null,
          area_id: area.id,
          area_nome: area.nome,
          tipo_atividade_id: tipo.id,
          tipo_atividade_nome: tipo.nome,
          data: paraBanco(data),
          quantidade: qtd,
          medido_em: medidoEm,
          concluiu_etapa: false,
          observacao,
          usuario_id: auth.usuarioId,
          usuario_nome: nome,
          ...operador,
          ...extras.dados,
        },
        select: { id: true },
      });
      const alvo = { cli, empresaId, apontamentoId: id };
      await gravarMaquinas(tx, alvo, maquinasDoPasto);
      await gravarMaoDeObra(tx, alvo, maoObraDoPasto);
      if (novasDoPasto.length) {
        const preparo = await prepararEstoque(tx, cli, processo, etapa, novasDoPasto, []);
        movimentos.push(...(await lancarLinhas(tx, contexto, cli, { processo, etapa, apontamentoId: id, dia: data, novas: novasDoPasto, preparo })));
      }
      await registrarEvento(
        contexto,
        {
          acao: 'create',
          entidade: 'ApontamentoAtividade',
          entidadeId: id,
          dadosNovos: {
            avulso: true,
            varios_pastos: { pasto: k + 1, de: pastos.length, operation_id: String(entrada.operation_id) },
            area_id: area.id,
            tipo_atividade_id: tipo.id,
            data,
            quantidade: qtd,
            medido_em: medidoEm,
            ...(operador.operador_id ? { operador_id: operador.operador_id } : {}),
            ...(novasDoPasto.length ? { produtos: retratoDasLinhas(novasDoPasto) } : {}),
            ...(maquinasDoPasto.length ? { maquinas: retratoDasMaquinas(maquinasDoPasto) } : {}),
            ...(maoObraDoPasto.length ? { mao_de_obra: retratoDaMaoDeObra(maoObraDoPasto) } : {}),
            ...extras.depois,
          },
        },
        tx
      );
      ids.push(id);
    }
    await numerarMovimentos(tx, cli, movimentos);
    const apontamentos = [];
    for (const id of ids) apontamentos.push(comoAvulsoPublico(await buscarAvulso(tx, cli, id, semAreas)));
    return { apontamentos };
  });
};
