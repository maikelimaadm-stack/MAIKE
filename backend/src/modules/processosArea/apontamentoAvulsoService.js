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
 */

import { Prisma } from '@prisma/client';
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

export const TIPO_AVULSO_LANCAR = 'apontamento_avulso_lancar';
export const TIPO_AVULSO_EDITAR = 'apontamento_avulso_editar';

/** Os campos do avulso além dos do apontamento (o pasto, o tipo e a exclusão). */
const SELECAO_AVULSO = Object.freeze({
  ...SELECAO_APONTAMENTO,
  empresa_id: true,
  area_id: true,
  area_nome: true,
  tipo_atividade_id: true,
  tipo_atividade_nome: true,
  excluido_em: true,
});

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

/** @param {any} tx @param {string} cli @param {string} id */
/**
 * Trava o avulso (FOR UPDATE) para a edição e a exclusão de um mesmo lançamento serem uma de cada vez: a segunda espera
 * a primeira gravar e lê as linhas que ela deixou. Só o avulso (sem etapa) da conta.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} cli @param {string} id
 */
const travarAvulso = async (tx, cli, id) => {
  await tx.$queryRaw`SELECT id FROM "ApontamentoAtividade" WHERE cliente_id = ${cli} AND id = ${id} AND processo_area_etapa_id IS NULL FOR UPDATE`;
};

const buscarAvulso = (tx, cli, id) =>
  tx.apontamentoAtividade.findFirst({ where: { cliente_id: cli, id, processo_area_etapa_id: null }, select: SELECAO_AVULSO });

/** O lançamento avulso no formato da API (o custo sai dele; a rota corta os valores sem "ver custos"). @param {Record<string, any>} a */
export const comoAvulsoPublico = (a) => ({
  ...comoApontamentoPublico(a),
  empresa_id: a.empresa_id,
  avulso: true,
  area_id: a.area_id,
  area_nome: a.area_nome,
  tipo_atividade_id: a.tipo_atividade_id,
  tipo_atividade_nome: a.tipo_atividade_nome,
});

/** @param {any} tx @param {string} cli @param {string} empresaId @param {string} areaId @param {string} tipoId */
const carregarPastoETipo = async (tx, cli, empresaId, areaId, tipoId) => {
  const area = await tx.areaPastagem.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id: areaId }, select: { id: true, nome: true, ativo: true, tamanho_hectares: true } });
  if (!area) throw processoAreaInvalido('avulso_area_nao_encontrada');
  if (!area.ativo) throw processoAreaInvalido('avulso_area_inativa');
  const tipo = await tx.tipoAtividade.findFirst({ where: { cliente_id: cli, id: tipoId }, select: { id: true, nome: true, ativo: true, medido_em: true } });
  if (!tipo) throw processoAreaInvalido('avulso_tipo_nao_encontrado');
  if (!tipo.ativo) throw processoAreaInvalido('tipo_inativo');
  return { area, tipo };
};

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
 * Lançar um avulso: pasto + tipo + data, a quantidade opcional (D-PROD-531), com produtos, máquinas e mão de obra
 * opcionais.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{empresa_id: string, area_id: string, tipo_atividade_id: string, data: string, quantidade?: number|null, observacao?: string|null, produtos?: any[], maquinas?: any[], mao_de_obra?: any[], operation_id?: string}} entrada
 */
export const lancarAvulso = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  if ((temLinhas(entrada.produtos) || temLinhas(entrada.maquinas) || temLinhas(entrada.mao_de_obra)) && !entrada.operation_id) {
    throw processoAreaInvalido('operation_id_obrigatorio');
  }
  const idempotencia = entrada.operation_id
    ? { operationId: String(entrada.operation_id), tipo: TIPO_AVULSO_LANCAR, payload: { avulso: true, ...entrada, operation_id: undefined } }
    : null;
  return executarAvulso(auth, idempotencia, async (tx) => {
    const cli = auth.clienteId;
    const empresaId = String(entrada.empresa_id);
    const { hoje } = await hojeDaEmpresa(tx, cli, empresaId);
    const { area, tipo } = await carregarPastoETipo(tx, cli, empresaId, String(entrada.area_id), String(entrada.tipo_atividade_id));
    const medidoEm = tipo.medido_em || 'HA';
    const quantidade = quantidadeDoCorpo(entrada.quantidade);
    const data = entrada.data;
    validarAvulso({ hoje, data, quantidade, medidoEm, tamanhoHa: Number(area.tamanho_hectares) });

    const lancamento = { empresa_id: empresaId, area_nome: area.nome };
    const { processo, etapa } = shimDoAvulso(lancamento, tipo);
    const novas = linhasPedidas(etapa, entrada.produtos);
    const maquinas = maquinasPedidas(etapa, entrada.maquinas);
    const maoObra = maoDeObraPedida(etapa, entrada.mao_de_obra);
    // As máquinas (trava os bens) e a mão de obra são conferidas antes de gravar qualquer coisa.
    const linhasMaquina = await prepararMaquinas(tx, cli, processo, etapa, data, maquinas);
    const linhasMaoObra = await prepararMaoDeObra(tx, cli, processo, etapa, maoObra);

    const usuario = await buscarNomeDoUsuario(tx, cli, auth.usuarioId);
    const nome = String(usuario?.nome || usuario?.login || auth.login || auth.usuarioId).trim().slice(0, 255);
    const observacao = typeof entrada.observacao === 'string' && entrada.observacao.trim() ? entrada.observacao.trim().toUpperCase() : null;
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
        quantidade,
        medido_em: medidoEm,
        concluiu_etapa: false,
        observacao,
        usuario_id: auth.usuarioId,
        usuario_nome: nome,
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
    await registrarEvento(
      contexto,
      {
        acao: 'create',
        entidade: 'ApontamentoAtividade',
        entidadeId: id,
        dadosNovos: {
          avulso: true,
          area_id: area.id,
          tipo_atividade_id: tipo.id,
          data,
          quantidade,
          medido_em: medidoEm,
          ...(novas.length ? { produtos: retratoDasLinhas(novas) } : {}),
          ...(linhasMaquina.length ? { maquinas: retratoDasMaquinas(linhasMaquina) } : {}),
          ...(linhasMaoObra.length ? { mao_de_obra: retratoDaMaoDeObra(linhasMaoObra) } : {}),
        },
      },
      tx
    );
    return comoAvulsoPublico(await buscarAvulso(tx, cli, id));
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
    await travarAvulso(tx, cli, apontamentoId);
    const apontamento = await buscarAvulso(tx, cli, apontamentoId);
    if (!apontamento || apontamento.excluido_em) throw apontamentoAtividadeNotFound();
    const tipo = await tx.tipoAtividade.findFirst({ where: { cliente_id: cli, id: apontamento.tipo_atividade_id }, select: { id: true, nome: true, medido_em: true } });
    if (!tipo) throw processoAreaInvalido('avulso_tipo_nao_encontrado');
    const { processo, etapa } = shimDoAvulso({ empresa_id: apontamento.empresa_id, area_nome: apontamento.area_nome }, { ...tipo, medido_em: apontamento.medido_em });

    const vigentes = apontamento.produtos ?? [];
    const vigentesMaquina = apontamento.maquinas ?? [];
    const novas = trocaProdutos ? linhasPedidas(etapa, entrada.produtos) : [];
    const maquinas = trocaMaquinas ? maquinasPedidas(etapa, entrada.maquinas) : [];
    const maoObra = trocaMaoObra ? maoDeObraPedida(etapa, entrada.mao_de_obra) : [];
    const { hoje } = await hojeDaEmpresa(tx, cli, apontamento.empresa_id);
    const area = await tx.areaPastagem.findFirst({ where: { cliente_id: cli, id: apontamento.area_id }, select: { tamanho_hectares: true } });
    const data = entrada.data ?? comoDataPura(apontamento.data);
    // D-PROD-531: `quantidade: null` apaga a área informada; ausente, fica a gravada (que pode ser nula).
    const quantidade = entrada.quantidade !== undefined ? quantidadeDoCorpo(entrada.quantidade) : quantidadeGravada(apontamento.quantidade);
    validarAvulso({ hoje, data, quantidade, medidoEm: apontamento.medido_em, tamanhoHa: Number(area?.tamanho_hectares ?? 0) });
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

    /** @type {Record<string, any>} */
    const campos = { data: paraBanco(data), quantidade };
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
        motivoEstorno: `Edição da atividade avulsa: ${apontamento.area_nome}`.slice(0, 255),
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
        },
        dadosNovos: { avulso: true, data, quantidade, ...(trocaProdutos ? { produtos: retratoDasLinhas(novas) } : {}) },
      },
      tx
    );
    return comoAvulsoPublico(await buscarAvulso(tx, cli, apontamento.id));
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
    await travarAvulso(tx, cli, apontamentoId);
    const apontamento = await buscarAvulso(tx, cli, apontamentoId);
    if (!apontamento || apontamento.excluido_em) throw apontamentoAtividadeNotFound();
    const tipo = await tx.tipoAtividade.findFirst({ where: { cliente_id: cli, id: apontamento.tipo_atividade_id }, select: { id: true, nome: true, medido_em: true } });
    const { processo, etapa } = shimDoAvulso({ empresa_id: apontamento.empresa_id, area_nome: apontamento.area_nome }, { nome: tipo?.nome ?? apontamento.tipo_atividade_nome, medido_em: apontamento.medido_em });
    const vigentes = apontamento.produtos ?? [];
    const vigentesMaquina = apontamento.maquinas ?? [];
    const vigentesMaoObra = apontamento.maoObra ?? [];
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
      const motivoEstorno = `Exclusão da atividade avulsa: ${apontamento.area_nome}`.slice(0, 255);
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
        dadosNovos: { excluido_logico: true, ...(recalculo ? { recalculo } : {}) },
      },
      tx
    );
    return { ok: true };
  });
};

/**
 * Lista dos avulsos ativos da fazenda, com filtros opcionais (pasto, tipo, período, máquina e funcionário). Sem o
 * custo ser cortado aqui: a rota corta os valores (ver "ver custos").
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{empresa_id: string, area_id?: string, tipo_atividade_id?: string, de?: string, ate?: string, bem_id?: string, parceiro_id?: string}} filtros
 */
export const listarAvulsos = async (contexto, filtros) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  /** @type {Record<string, any>} */
  const where = { cliente_id: cli, empresa_id: String(filtros.empresa_id), processo_area_etapa_id: null, excluido_em: null };
  if (filtros.area_id) where.area_id = String(filtros.area_id);
  if (filtros.tipo_atividade_id) where.tipo_atividade_id = String(filtros.tipo_atividade_id);
  if (filtros.de || filtros.ate) where.data = { ...(filtros.de ? { gte: paraBanco(filtros.de) } : {}), ...(filtros.ate ? { lte: paraBanco(filtros.ate) } : {}) };
  if (filtros.bem_id) where.maquinas = { some: { bem_id: String(filtros.bem_id), excluido_em: null } };
  if (filtros.parceiro_id) where.maoObra = { some: { parceiro_id: String(filtros.parceiro_id), excluido_em: null } };
  try {
    const linhas = await getPrismaClient().apontamentoAtividade.findMany({
      where,
      select: SELECAO_AVULSO,
      orderBy: [{ data: 'desc' }, { createdAt: 'desc' }],
    });
    return linhas.map(comoAvulsoPublico);
  } catch (erro) {
    return tratarIndisponivel(erro);
  }
};
