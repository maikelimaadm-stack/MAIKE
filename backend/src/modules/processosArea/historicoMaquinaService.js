/**
 * D-PROD-643 — o HISTÓRICO da máquina: tudo o que um bem (máquina ou veículo) fez, numa leitura só, sem apagar nada.
 *
 * - Os serviços em que entrou, com a entrada, a saída (`saiu_em`) e a conclusão do serviço: a máquina que saiu do
 *   serviço continua aqui (sair é `ativo = false`, a linha nunca é apagada).
 * - O diário dela em todos os serviços (dias, deslocamentos, trocas, paradas, abastecimentos, manutenções, insumos).
 * - As linhas de máquina dos lançamentos de atividade em vigor e os abastecimentos confirmados do Patrimônio.
 * - O resumo do período: o uso na unidade do medidor do CADASTRO (h, km ou ciclos; nunca fixo em horas), o
 *   combustível (litros, litros por unidade e custo), as manutenções (custo e horas paradas), a depreciação gerencial
 *   do período (prévia linear do cadastro, quando o bem é depreciável) e o custo por unidade do medidor:
 *   (combustível + manutenção + depreciação) ÷ uso.
 * - D-PROD-760: o abastecimento é um registro só (`abastecimentos`), venha do menu ou do mapa; no `diario` só ficam as
 *   linhas de abastecimento de antes dela.
 * - D-PROD-644: as manutenções do bem (com peças, mão de obra e terceiro) entram na lista e no resumo; o registro do
 *   diário excluído (exclusão lógica) não aparece nem conta.
 * - Os valores em R$ vão em campos chamados `custo`/`custo_unitario`: o gancho das rotas de `/processos-area` tira de
 *   quem não tem "ver custos".
 * - Só leitura. O tenant vem da sessão; a fazenda é conferida; bem de outra conta ou fazenda é "não encontrado".
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { Dec } from '../financeiro/decimalFinanceiro.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { ehContador, leituraVigente, pisoOperacional, pontoDoCadastro } from '../patrimonio/abastecimentoMedidor.js';
import { simularDepreciacaoLinear } from '../patrimonio/depreciacaoLinear.js';
import { comoDiarioPublico } from './diarioMaquinaService.js';
import { bancoTemManutencao } from '../manutencao/manutencaoBanco.js';
import { SELECAO_MANUTENCAO, comoManutencaoPublica } from '../manutencao/manutencaoBemService.js';
import { exigirMaquinasServicoNoBanco } from './maquinasServicoBanco.js';
import { dataPura } from './servicoComum.js';

const CASAS_4 = 4;
const CASAS_DINHEIRO = 2;

/** @param {any} v */
const dec = (v) => (v === null || v === undefined ? null : new Dec(v.toString()));
/** @param {any} v @param {number} [casas] */
const texto = (v, casas = CASAS_4) => (v === null || v === undefined ? null : new Dec(v.toString()).toFixed(casas));

const bemNaoEncontrado = () =>
  new AppError('APONTAMENTO_ATIVIDADE_NOT_FOUND', 'a máquina não foi encontrada', { details: { field: 'bemId', reason: 'bem_inexistente' } });

/** O uso de um registro do diário pelas leituras (final − inicial), ou nulo. @param {Record<string, any>} d */
const usoDoRegistro = (d) => {
  const i = dec(d.horimetro_inicial);
  const f = dec(d.horimetro_final);
  return i && f && f.gt(i) ? f.minus(i) : null;
};

/** As competências (AAAA-MM) de `de` a `ate`, inclusive. @param {string} de @param {string} ate */
const mesesEntre = (de, ate) => {
  const [a1, m1] = de.split('-').map(Number);
  const [a2, m2] = ate.split('-').map(Number);
  return Math.max(0, (a2 - a1) * 12 + (m2 - m1) + 1);
};

/**
 * A depreciação gerencial do período: as competências (AAAA-MM) de `de` a `ate` que caem dentro do cronograma da prévia
 * linear do cadastro (da primeira à última competência), com a quota mensal e a última quota no seu mês. Bem não
 * depreciável ou parâmetros incompletos: nulo.
 * @param {Record<string, any>} bem @param {string} de AAAA-MM @param {string} ate AAAA-MM
 * @returns {{ meses: number, valor: import('decimal.js').Decimal } | null}
 */
const depreciacaoNoPeriodo = (bem, de, ate) => {
  if (!bem.depreciavel) return null;
  let p;
  try {
    p = simularDepreciacaoLinear({
      valor_aquisicao: bem.valor_aquisicao,
      custo_incorporacao: bem.custo_incorporacao,
      residual_modo: bem.residual_modo,
      valor_residual: bem.valor_residual,
      residual_percentual: bem.residual_percentual,
      vida_util_meses: bem.vida_util_meses,
      data_inicio_depreciacao: bem.data_inicio_depreciacao,
    });
  } catch {
    return null;
  }
  const inicio = de > p.primeira_competencia ? de : p.primeira_competencia;
  const fim = ate < p.ultima_competencia ? ate : p.ultima_competencia;
  if (fim < inicio) return { meses: 0, valor: new Dec(0) };
  const meses = mesesEntre(inicio, fim);
  const quota = new Dec(p.quota_mensal);
  const valor = fim === p.ultima_competencia ? quota.times(meses - 1).plus(new Dec(p.ultima_quota)) : quota.times(meses);
  return { meses, valor };
};

/**
 * O histórico de um bem na fazenda, no período opcional (`de`/`ate`, AAAA-MM-DD, inclusive).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} bemId
 * @param {{ empresa_id: string, de?: string, ate?: string }} filtros
 */
export const historicoDaMaquina = async (contexto, bemId, filtros) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cli = auth.clienteId;
  const prisma = getPrismaClient();
  await exigirMaquinasServicoNoBanco(prisma);
  const empresaId = await exigirEmpresaDoTenant(prisma, cli, filtros.empresa_id);
  const bem = await prisma.bemPatrimonial.findFirst({
    where: { cliente_id: cli, empresa_id: empresaId, id: String(bemId) },
    select: {
      id: true,
      nome: true,
      codigo_frota: true,
      natureza: true,
      ativo: true,
      medidor_tipo: true,
      medidor_unidade: true,
      medidor_leitura_atual: true,
      medidor_data_leitura: true,
      custo_uso_unitario: true,
      depreciavel: true,
      valor_aquisicao: true,
      custo_incorporacao: true,
      residual_modo: true,
      valor_residual: true,
      residual_percentual: true,
      vida_util_meses: true,
      data_inicio_depreciacao: true,
    },
  });
  if (!bem) throw bemNaoEncontrado();

  const de = filtros.de ? String(filtros.de) : null;
  const ate = filtros.ate ? String(filtros.ate) : null;
  if (de && ate && ate < de) {
    throw new AppError('REQUEST_VALIDATION_FAILED', 'o fim do período não pode ser antes do início', { details: { field: 'ate', reason: 'periodo_invertido' } });
  }
  /** @type {Record<string, Date>} */
  const periodo = {};
  if (de) periodo.gte = new Date(`${de}T00:00:00.000Z`);
  if (ate) periodo.lte = new Date(`${ate}T00:00:00.000Z`);
  const noPeriodo = Object.keys(periodo).length ? periodo : undefined;

  const comManutencao = await bancoTemManutencao(prisma);
  const [servicos, diario, linhas, abastecimentos, conclusoes, manutencoesBem] = await Promise.all([
    prisma.maquinaServico.findMany({
      where: { cliente_id: cli, empresa_id: empresaId, bem_id: bem.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        servico_id: true,
        area_id: true,
        area_nome: true,
        tipo_atividade_nome: true,
        implemento_bem_id: true,
        operador_nome: true,
        ativo: true,
        saiu_em: true,
        createdAt: true,
      },
    }),
    prisma.diarioMaquina
      .findMany({
        where: { cliente_id: cli, empresa_id: empresaId, bem_id: bem.id, ...(comManutencao ? { excluido_em: null } : {}), ...(noPeriodo ? { data: noPeriodo } : {}) },
        orderBy: [{ data: 'desc' }, { createdAt: 'desc' }],
        select: {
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
            ...(comManutencao ? { where: { excluido_em: null } } : {}),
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
        },
      })
      .then((r) => r.map(comoDiarioPublico)),
    prisma.apontamentoAtividadeMaquina.findMany({
      where: { cliente_id: cli, empresa_id: empresaId, bem_id: bem.id, excluido_em: null, apontamento: { excluido_em: null, ...(noPeriodo ? { data: noPeriodo } : {}) } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        apontamento_atividade_id: true,
        leitura_inicial: true,
        leitura_final: true,
        uso: true,
        custo_unitario: true,
        area_feita: true,
        operador_nome: true,
        servico_nome: true,
        // O lançamento de uma etapa do planejamento não guarda o pasto nem o tipo: são os do processo e da etapa.
        apontamento: { select: { data: true, area_nome: true, tipo_atividade_nome: true, etapa: { select: { tipo_atividade_nome: true, processo: { select: { area_nome: true } } } } } },
      },
    }),
    prisma.abastecimentoBem.findMany({
      where: { cliente_id: cli, empresa_id: empresaId, bem_id: bem.id, status: 'CONFIRMADO', ...(noPeriodo ? { data_operacional: noPeriodo } : {}) },
      orderBy: [{ data_operacional: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, numero: true, data_operacional: true, quantidade: true, unidade: true, custo_total: true, medidor_leitura: true, responsavel_nome: true, area_nome: true, produto: { select: { nome_produto: true } }, maquinaServico: { select: { servico_id: true, tipo_atividade_nome: true, servico: { select: { excluido_em: true } } } } },
    }),
    prisma.servicoConcluido.findMany({ where: { cliente_id: cli, empresa_id: empresaId }, select: { servico_id: true, data: true } }),
    comManutencao
      ? prisma.manutencaoBem
          .findMany({
            where: { cliente_id: cli, empresa_id: empresaId, bem_id: bem.id, excluido_em: null, ...(noPeriodo ? { data: noPeriodo } : {}) },
            select: SELECAO_MANUTENCAO,
            orderBy: [{ data: 'desc' }, { createdAt: 'desc' }],
          })
          .then((r) => r.map(comoManutencaoPublica))
      : Promise.resolve([]),
  ]);
  const concluidoEm = new Map(conclusoes.map((c) => [c.servico_id, dataPura(c.data)]));

  // ─── o resumo ──────────────────────────────────────────────────────────────
  let uso = new Dec(0);
  let litros = new Dec(0);
  let custoCombustivel = new Dec(0);
  let custoManutencao = new Dec(0);
  let horasParada = new Dec(0);
  let manutencoes = 0;
  let paradas = 0;
  /** @type {string[]} */
  const datas = [];
  for (const d of diario) {
    datas.push(d.data);
    if (d.tipo === 'dia' || d.tipo === 'deslocamento') {
      const u = usoDoRegistro(d);
      if (u) uso = uso.plus(u);
    }
    if (d.tipo === 'parada' || d.parou) paradas += 1;
    if (d.tipo === 'abastecimento') {
      litros = litros.plus(dec(d.litros) ?? 0);
      for (const p of d.produtos) custoCombustivel = custoCombustivel.plus(dec(p.custo) ?? 0);
    }
    if (d.tipo === 'manutencao') {
      manutencoes += 1;
      custoManutencao = custoManutencao.plus(dec(d.custo) ?? 0);
      horasParada = horasParada.plus(dec(d.horas_parada) ?? 0);
    }
  }
  for (const m of manutencoesBem) {
    if (m.data) datas.push(m.data);
    manutencoes += 1;
    custoManutencao = custoManutencao.plus(dec(m.custo_total) ?? 0);
    horasParada = horasParada.plus(dec(m.horas_parada) ?? 0);
  }
  for (const l of linhas) {
    const d = dataPura(l.apontamento.data);
    if (d) datas.push(d);
    uso = uso.plus(dec(l.uso) ?? 0);
  }
  for (const a of abastecimentos) {
    const d = dataPura(a.data_operacional);
    if (d) datas.push(d);
    if (String(a.unidade ?? '').toUpperCase() === 'L') litros = litros.plus(dec(a.quantidade) ?? 0);
    custoCombustivel = custoCombustivel.plus(dec(a.custo_total) ?? 0);
  }
  datas.sort();
  const deprec = datas.length ? depreciacaoNoPeriodo(bem, (de ?? datas[0]).slice(0, 7), (ate ?? datas[datas.length - 1]).slice(0, 7)) : null;
  const custoDepreciacao = deprec ? deprec.valor : null;
  const custoTotal = custoCombustivel.plus(custoManutencao).plus(custoDepreciacao ?? 0);
  const temUso = uso.gt(0);
  const contador = ehContador(bem.medidor_tipo);
  const vigente = contador ? leituraVigente(pontoDoCadastro(bem), await pisoOperacional(prisma, cli, bem.id, bem.medidor_tipo)) : null;

  return {
    bem: {
      id: bem.id,
      nome: bem.nome,
      codigo_frota: bem.codigo_frota ?? null,
      natureza: bem.natureza,
      ativo: bem.ativo,
      medidor_tipo: bem.medidor_tipo ?? null,
      medidor_unidade: bem.medidor_unidade ?? null,
      leitura_atual: vigente ? { leitura: vigente.leitura, data: vigente.data, origem: vigente.origem } : null,
    },
    periodo: { de, ate },
    resumo: {
      uso: contador ? uso.toFixed(CASAS_4) : null,
      unidade: contador ? bem.medidor_unidade ?? null : null,
      combustivel: {
        litros: litros.toFixed(CASAS_4),
        litros_por_unidade: temUso && litros.gt(0) ? litros.dividedBy(uso).toFixed(CASAS_4) : null,
        custo: custoCombustivel.toFixed(CASAS_DINHEIRO),
      },
      manutencao: { registros: manutencoes, horas_parada: horasParada.toFixed(CASAS_4), custo: custoManutencao.toFixed(CASAS_DINHEIRO) },
      paradas: { registros: paradas },
      depreciacao: { meses: deprec ? deprec.meses : 0, custo: custoDepreciacao ? custoDepreciacao.toFixed(CASAS_DINHEIRO) : null },
      custo: custoTotal.toFixed(CASAS_DINHEIRO),
      // R$ por unidade do medidor do cadastro (h, km…): (combustível + manutenção + depreciação) ÷ uso.
      custo_unitario: temUso ? custoTotal.dividedBy(uso).toFixed(CASAS_DINHEIRO) : null,
    },
    servicos: servicos.map((m) => ({
      id: m.id,
      servico_id: m.servico_id,
      area_id: m.area_id ?? null,
      area_nome: m.area_nome ?? null,
      tipo_atividade_nome: m.tipo_atividade_nome,
      implemento_bem_id: m.implemento_bem_id ?? null,
      operador_nome: m.operador_nome,
      ativo: m.ativo,
      entrou_em: m.createdAt.toISOString(),
      saiu_em: m.saiu_em ? m.saiu_em.toISOString() : null,
      servico_concluido_em: concluidoEm.get(m.servico_id) ?? null,
    })),
    diario,
    lancamentos: linhas.map((l) => ({
      id: l.id,
      apontamento_atividade_id: l.apontamento_atividade_id,
      data: dataPura(l.apontamento.data),
      area_nome: l.apontamento.area_nome ?? l.apontamento.etapa?.processo?.area_nome ?? null,
      tipo_atividade_nome: l.servico_nome ?? l.apontamento.tipo_atividade_nome ?? l.apontamento.etapa?.tipo_atividade_nome ?? null,
      operador_nome: l.operador_nome ?? null,
      leitura_inicial: texto(l.leitura_inicial),
      leitura_final: texto(l.leitura_final),
      uso: texto(l.uso),
      area_feita: texto(l.area_feita),
      custo_unitario: texto(l.custo_unitario),
    })),
    // Os valores da manutenção vão só em `custo` (o gancho das rotas tira de quem não vê custo).
    manutencoes: manutencoesBem.map((m) => ({
      id: m.id,
      tipo: m.tipo,
      descricao: m.descricao,
      data: m.data,
      situacao: m.situacao,
      data_conclusao: m.data_conclusao,
      leitura: m.leitura,
      medidor_unidade: m.medidor_unidade,
      horas_parada: m.horas_parada,
      oficina_nome: m.oficina_nome,
      plano_nome: m.plano_nome,
      servico_id: m.servico_id,
      itens: m.itens.map((/** @type {Record<string, any>} */ i) => ({ produto_nome: i.produto_nome, quantidade: i.quantidade, unidade: i.unidade, custo: i.custo })),
      custo: m.custo_total,
    })),
    abastecimentos: abastecimentos.map((a) => ({
      id: a.id,
      numero: a.numero,
      data: dataPura(a.data_operacional),
      produto_nome: a.produto?.nome_produto ?? null,
      quantidade: texto(a.quantidade),
      unidade: a.unidade,
      leitura: texto(a.medidor_leitura),
      operador_nome: a.responsavel_nome ?? null,
      area_nome: a.area_nome ?? null,
      servico_id: a.maquinaServico && !a.maquinaServico.servico.excluido_em ? a.maquinaServico.servico_id : null,
      tipo_atividade_nome: a.maquinaServico && !a.maquinaServico.servico.excluido_em ? a.maquinaServico.tipo_atividade_nome : null,
      custo: texto(a.custo_total, CASAS_DINHEIRO),
    })),
  };
};
