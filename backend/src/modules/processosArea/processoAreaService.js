/**
 * Serviço do Processo na área (ATIVIDADES-C): um Modelo de processo aplicado num pasto, com a data de início.
 * É o planejamento. ATIVIDADES-D: o que foi feito em cada etapa vem dos apontamentos (apontamentoAtividadeService.js);
 * aqui ficam a forma pública com o andamento (datas reprogramadas, atraso, próxima etapa) e as regras do processo que
 * dependem dos apontamentos (editar, excluir). NÃO mexe em estoque, custo nem carência.
 *
 * - Aplicar 1 modelo em N áreas com 1 data de início cria 1 processo por área na MESMA transação: se uma área
 *   falhar, nenhum processo é criado.
 * - As etapas são COPIADAS do modelo (editar o modelo depois não muda o processo). O modelo é só a atividade: nada de
 *   produto vem dele. Os produtos previstos de cada etapa (produto + dose/ha) são digitados no planejamento: no corpo
 *   do criar (valem para todas as áreas escolhidas) e depois pela troca da lista da etapa (`trocarProdutosPrevistos`).
 *   Planejamento antigo, criado com produtos copiados, continua com os produtos que tem (nada é recalculado).
 * - Só 1 processo ABERTO por área (conferido aqui com a frase clara; o índice único parcial é a última barreira).
 * - As datas previstas são calculadas (datasPrevistas.js), nunca gravadas.
 * - `empresa_id` vem da área, nunca do corpo.
 */

import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { AppError, processoAreaNotFound, processoAreaInvalido, processoAreaAbertoConflito, processoAreaDeleteBlocked } from '../../shared/errors/AppError.js';
import { agoraDoServidor, diaNoFuso, normalizarFusoIana } from '../rebanhoLedger/rebanhoLedgerTempo.js';
import { resolverUnidade, unidadeEstoqueEfetiva } from '../produtos/produtoUnidadesConversao.js';
import {
  listarProcessosArea,
  listarLinhasDosProcessos,
  listarEtapasParaOAtraso,
  lerProcessosArea,
  PROCESSOS_POR_BLOCO,
  buscarProcessoArea,
  buscarModeloParaAplicar,
  buscarAreasParaAplicar,
  buscarTamanhoDaArea,
  buscarAbertosDasAreas,
  inserirProcessoArea,
  buscarProdutosPorId,
  trocarProdutosPrevistosDaEtapa,
  atualizarProcessoAreaPorId,
  excluirProcessoAreaPorId,
  buscarFusosDasEmpresas,
  travarProcessoArea,
} from './processoAreaRepository.js';
import { camposNovosPublicos, operadorPublico } from './operadorLancamento.js';
import { andamentoDoProcesso } from './datasPrevistas.js';
import { FILTRO_SO_ATRASADOS, casaNaBusca, casaNoAtraso, casaNosFiltros, comecoDaPagina, diasDeInicio, lugarDoProcesso, naOrdemPedida, resumoDosProcessos } from './paginaDeProcessos.js';
import { ID_DE_CURSOR } from '../../shared/pagination/keysetCursor.js';
import { ZERO_F, arredF, divF, fracaoDe, somaF, somarF, vezesF } from '../../shared/fracaoExata.js';
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';
import { vinculosQuePrendem } from '../vinculos/vinculosRegra.js';

export const SITUACOES = Object.freeze(['ABERTO', 'CONCLUIDO', 'CANCELADO']);
/** No máximo 20 produtos previstos por etapa do planejamento. */
export const PRODUTOS_PREVISTOS_POR_ETAPA_MAX = 20;
/** A dose por ha em texto decimal: maior que zero, até 10 dígitos inteiros e 4 casas (a coluna é Decimal(14,4)). */
export const PADRAO_DOSE_PREVISTA = /^\d{1,10}(\.\d{1,4})?$/;
/** ATIVIDADES-D — situação da etapa (conferida aqui; o banco não tem CHECK de domínio). */
export const SITUACOES_ETAPA = Object.freeze(['PENDENTE', 'EM_ANDAMENTO', 'FEITA', 'PULADA']);

/** @param {unknown} valor */
const semAcento = (valor) =>
  String(valor ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toUpperCase();

/**
 * Uso compatível da área com o "Vale para" do modelo: pastagem aceita PASTAGEM ou AMBOS; agricultura aceita
 * LAVOURA ou AMBOS. Reserva, APP e infraestrutura não recebem processo.
 * @param {unknown} tipoCultura @param {string} valePara
 */
export const areaServeParaModelo = (tipoCultura, valePara) => {
  const cultura = semAcento(tipoCultura || 'Pastagem');
  if (cultura === 'PASTAGEM') return valePara === 'PASTAGEM' || valePara === 'AMBOS';
  if (cultura === 'AGRICULTURA' || cultura === 'LAVOURA') return valePara === 'LAVOURA' || valePara === 'AMBOS';
  return false;
};

/** @param {unknown} valor */
const textoOuNulo = (valor) => {
  if (typeof valor !== 'string') return valor === undefined ? undefined : null;
  const limpo = valor.trim();
  return limpo === '' ? null : limpo.toUpperCase();
};

/** @param {unknown} valor */
const numeroOuNulo = (valor) => {
  if (valor === null || valor === undefined) return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
};

/** Data pura do banco (`@db.Date`, meia-noite UTC) → `AAAA-MM-DD`. @param {unknown} valor */
export const comoDataPura = (valor) => (valor instanceof Date ? valor.toISOString().slice(0, 10) : valor ? String(valor).slice(0, 10) : null);

/** `AAAA-MM-DD` → Date para o `@db.Date` (meia-noite UTC: sem fuso). @param {string} data */
export const paraBanco = (data) => new Date(`${data}T00:00:00.000Z`);

/** Arredonda as somas de Decimal (evita 59.99999). @param {number} n */
export const arredondar = (n) => Math.round(n * 10000) / 10000;

/**
 * ATIVIDADES-F1 — dinheiro com 2 casas. D-PROD-679: em conta exata (`fracaoExata`, meio para cima), não em `Number`:
 * 2,5 h × 0,41 = 1,025 dava 1,02 e agora dá 1,03, como no motor financeiro.
 * @param {number|import('../../shared/fracaoExata.js').Fracao} n
 */
const centavos = (n) => /** @type {number} */ (arredF(/** @type {any} */ (fracaoDe(n) ?? ZERO_F), 2));

/**
 * ATIVIDADES-F1 — o custo somado de um conjunto de linhas, separado em produto, máquina e mão de obra. Linha sem
 * custo (valor da saída ausente, ou custo do cadastro vazio no dia) não soma e é contada em `linhas_sem_custo`.
 * @param {{produtos: number|import('../../shared/fracaoExata.js').Fracao, maquinas: number|import('../../shared/fracaoExata.js').Fracao, mao_de_obra: number|import('../../shared/fracaoExata.js').Fracao, linhas_sem_custo: number}[]} partes
 */
export const somarCustos = (partes) => {
  // D-PROD-679: as somas em fração exata (0,1 + 0,2 = 0,3, sem resíduo).
  const f = (/** @type {unknown} */ v) => fracaoDe(v) ?? ZERO_F;
  let produtosF = ZERO_F;
  let maquinasF = ZERO_F;
  let maoDeObraF = ZERO_F;
  let semCusto = 0;
  for (const p of partes) {
    produtosF = somaF(produtosF, f(p.produtos));
    maquinasF = somaF(maquinasF, f(p.maquinas));
    maoDeObraF = somaF(maoDeObraF, f(p.mao_de_obra));
    semCusto += p.linhas_sem_custo;
  }
  const produtos = centavos(produtosF);
  const maquinas = centavos(maquinasF);
  const maoDeObra = centavos(maoDeObraF);
  return { produtos, maquinas, mao_de_obra: maoDeObra, total: centavos(somarF([f(produtos), f(maquinas), f(maoDeObra)])), linhas_sem_custo: semCusto };
};

/** Custo de uma linha: quantidade × custo unitário, ou nulo sem custo. @param {number|null} qtd @param {number|null} unit */
const custoDaLinha = (qtd, unit) => (qtd === null || unit === null ? null : centavos(vezesF(/** @type {any} */ (fracaoDe(qtd)), /** @type {any} */ (fracaoDe(unit)))));

/**
 * "Hoje" da fazenda para MOSTRAR o andamento (lista e respostas). Sem fuso configurado não há hoje: o andamento não
 * empurra nem marca atraso (o lançamento, esse sim, recusa sem fuso).
 * @param {unknown} fuso
 */
export const hojeNoFuso = (fuso) => {
  const valido = normalizarFusoIana(fuso);
  return valido ? diaNoFuso(agoraDoServidor(), valido) : null;
};

/** @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} empresaId */
export const hojeParaMostrar = async (tx, clienteId, empresaId) => {
  const empresa = await tx.empresa.findFirst({ where: { cliente_id: clienteId, id: empresaId }, select: { fuso_horario: true } });
  return hojeNoFuso(empresa?.fuso_horario);
};

/** D-PROD-531. @param {Record<string, any>} l uma linha de produto do apontamento */
const unidadeDeLancamentoDaLinha = (l) => {
  const emConversao = l.unidade && l.produto && String(l.unidade).toUpperCase() !== unidadeEstoqueEfetiva(l.produto);
  const texto = (/** @type {any} */ v) => (v === null || v === undefined ? null : new Prisma.Decimal(v).toFixed(4));
  return emConversao
    ? { unidade_lancamento: l.unidade, quantidade_lancamento: texto(l.quantidade), fator_lancamento: texto(l.fator) }
    : { unidade_lancamento: null, quantidade_lancamento: null, fator_lancamento: null };
};

/** @param {Record<string, any>} a */
const comoApontamentoSemCusto = (a) => ({
  id: a.id,
  data: comoDataPura(a.data),
  quantidade: numeroOuNulo(a.quantidade),
  medido_em: a.medido_em,
  concluiu_etapa: Boolean(a.concluiu_etapa),
  observacao: a.observacao ?? null,
  usuario_id: a.usuario_id,
  usuario_nome: a.usuario_nome,
  // Máquinas do serviço: o operador do lançamento (só depois da migration; antes, a resposta fica como era).
  ...operadorPublico(a),
  created_date: a.createdAt instanceof Date ? a.createdAt.toISOString() : a.createdAt,
  // ATIVIDADES-E1: os produtos gastos (cada um é uma saída do estoque), com o valor da saída.
  produtos: (Array.isArray(a.produtos) ? a.produtos : []).map((l) => ({
    id: l.id,
    ordem: l.ordem,
    produto_id: l.produto_id,
    produto_nome: l.produto?.nome_produto ?? null,
    local_estoque_id: l.local_estoque_id,
    local_nome: l.local?.nome ?? null,
    unidade: l.unidade,
    quantidade: numeroOuNulo(l.quantidade),
    quantidade_estoque: numeroOuNulo(l.quantidade_estoque),
    unidade_estoque: l.produto?.unidade_principal_estoque ?? null,
    // D-PROD-531: a unidade de lançamento no formato dos outros lançamentos (D-PROD-310): a sigla, a quantidade nela e
    // o fator GRAVADO; nulos quando a linha foi lançada na própria unidade de estoque.
    ...unidadeDeLancamentoDaLinha(l),
    valor_total: numeroOuNulo(l.movimento?.valor_total),
    movimento_numero: l.movimento?.numero_movimentacao ?? null,
  })),
  // ATIVIDADES-E2: as máquinas (leitura inicial → final, o uso na unidade do medidor) e a mão de obra.
  maquinas: (Array.isArray(a.maquinas) ? a.maquinas : []).map((l) => ({
    id: l.id,
    ordem: l.ordem,
    bem_id: l.bem_id,
    bem_nome: l.bem?.nome ?? null,
    codigo_frota: l.bem?.codigo_frota ?? null,
    implemento_bem_id: l.implemento_bem_id ?? null,
    implemento_nome: l.implemento?.nome ?? null,
    medidor_tipo: l.medidor_tipo,
    medidor_unidade: l.medidor_unidade ?? null,
    leitura_inicial: numeroOuNulo(l.leitura_inicial),
    leitura_final: numeroOuNulo(l.leitura_final),
    uso: numeroOuNulo(l.uso),
    // D-PROD-560: a máquina lançada sem horas (sem leituras): custo 0, e não conta como linha sem custo.
    sem_horas: l.leitura_final === null || l.leitura_final === undefined,
    custo_unitario: numeroOuNulo(l.custo_unitario),
    custo: l.leitura_final === null || l.leitura_final === undefined ? 0 : custoDaLinha(numeroOuNulo(l.uso), numeroOuNulo(l.custo_unitario)),
    // Máquinas do serviço: quem operou, o serviço e a área feita (só depois da migration).
    ...camposNovosPublicos(l),
  })),
  mao_de_obra: (Array.isArray(a.maoObra) ? a.maoObra : []).map((l) => ({
    id: l.id,
    ordem: l.ordem,
    parceiro_id: l.parceiro_id,
    parceiro_nome: l.parceiro?.nome ?? null,
    unidade: l.unidade,
    quantidade: numeroOuNulo(l.quantidade),
    custo_unitario: numeroOuNulo(l.custo_unitario),
    custo: custoDaLinha(numeroOuNulo(l.quantidade), numeroOuNulo(l.custo_unitario)),
  })),
});

/**
 * ATIVIDADES-F1 — o custo de um apontamento: a saída do estoque de cada produto (valor lido do movimento, que o
 * recálculo do estoque mantém), o uso de cada máquina × o custo de uso guardado no dia e a mão de obra × o custo da
 * hora ou da diária guardado no dia.
 *
 * O lançamento que identifica um serviço com máquinas soma também o que saiu pelo diário delas (`custoDoDiario.js`): os
 * insumos em produtos, o combustível em máquinas. Só nele vai `diario_por_ano` (o ano do registro do diário → R$), para
 * quem soma por ano: o serviço pode começar num ano e gastar no outro.
 * @param {ReturnType<typeof comoApontamentoSemCusto>} a
 * @param {import('./custoDoDiario.js').SaidaDoDiario[]} [doDiario]
 */
const custoDoApontamento = (a, doDiario = []) => {
  /** @param {Array<any>} valores */
  const parte = (valores) => ({ soma: somarF(valores.map((v) => fracaoDe(v) ?? ZERO_F)), sem: valores.filter((v) => v === null).length });
  const valoresDoDiario = (/** @type {boolean} */ combustivel) => doDiario.filter((s) => s.combustivel === combustivel).map((s) => numeroOuNulo(s.valor));
  const p = parte([...a.produtos.map((l) => l.valor_total), ...valoresDoDiario(false)]);
  const m = parte([...a.maquinas.map((l) => l.custo), ...valoresDoDiario(true)]);
  const o = parte(a.mao_de_obra.map((l) => l.custo));
  const custo = somarCustos([{ produtos: p.soma, maquinas: m.soma, mao_de_obra: o.soma, linhas_sem_custo: p.sem + m.sem + o.sem }]);
  if (!doDiario.length) return custo;
  const anos = [...new Set(doDiario.map((s) => String(s.data ?? a.data).slice(0, 4)))].sort();
  const doAno = (/** @type {string} */ ano) => parte(doDiario.filter((s) => String(s.data ?? a.data).startsWith(ano)).map((s) => numeroOuNulo(s.valor))).soma;
  return { ...custo, diario_por_ano: Object.fromEntries(anos.map((ano) => [ano, centavos(doAno(ano))])) };
};

/** @param {Record<string, any>} a */
export const comoApontamentoPublico = (a) => {
  const publico = comoApontamentoSemCusto(a);
  return { ...publico, custo: custoDoApontamento(publico, a.saidas_do_diario) };
};

/** ATIVIDADES-E1. @param {Record<string, any>} p */
const comoProdutoPrevistoPublico = (p) => ({
  id: p.id,
  ordem: p.ordem,
  produto_id: p.produto_id,
  produto_nome: p.produto_nome,
  unidade: p.unidade,
  dose_por_ha: numeroOuNulo(p.dose_por_ha),
});

/**
 * ATIVIDADES-F1 — o custo do processo: a soma das etapas e o R$/ha pela área trabalhada.
 * @param {Array<{custo: ReturnType<typeof somarCustos>}>} etapas @param {number|null} areaTrabalhada
 */
const custoDoProcesso = (etapas, areaTrabalhada) => {
  const soma = somarCustos(etapas.map((e) => e.custo));
  return { ...soma, por_ha: areaTrabalhada && areaTrabalhada > 0 ? centavos(/** @type {any} */ (divF(/** @type {any} */ (fracaoDe(soma.total)), /** @type {any} */ (fracaoDe(areaTrabalhada))))) : null };
};

/**
 * ATIVIDADES-D — a forma pública do processo, com o andamento calculado (datas reprogramadas, atraso, próxima etapa,
 * fim previsto) e o que cada etapa pode receber agora (`pode`). Nada disso é gravado.
 * @param {Record<string, any>} registro @param {string|null} [hoje] AAAA-MM-DD no fuso da fazenda
 */
export const comoProcessoAreaPublico = (registro, hoje = null) => {
  const etapas = Array.isArray(registro.etapas) ? registro.etapas : [];
  const dataInicio = comoDataPura(registro.data_inicio);
  const situacao = registro.situacao;
  const etapasDatas = etapas.map((etapa) => ({ ...etapa, data_conclusao: comoDataPura(etapa.data_conclusao) }));
  const andamento = andamentoDoProcesso(dataInicio, etapasDatas, hoje, situacao);
  const areaTrabalhada = numeroOuNulo(registro.area_trabalhada_ha);
  const aberto = situacao === 'ABERTO';
  const mexivel = aberto || situacao === 'CONCLUIDO';
  const publicas = etapasDatas.map((etapa, indice) => {
    const apontamentos = (Array.isArray(etapa.apontamentos) ? etapa.apontamentos : []).map(comoApontamentoPublico);
    const feito = arredondar(apontamentos.reduce((soma, a) => soma + (a.quantidade ?? 0), 0));
    const medidoEm = etapa.tipoAtividade?.medido_em ?? apontamentos[apontamentos.length - 1]?.medido_em ?? 'HA';
    const situacaoEtapa = etapa.situacao ?? 'PENDENTE';
    const emAberto = situacaoEtapa === 'PENDENTE' || situacaoEtapa === 'EM_ANDAMENTO';
    return {
      id: etapa.id,
      ordem: etapa.ordem,
      tipo_atividade_id: etapa.tipo_atividade_id,
      tipo_atividade_nome: etapa.tipo_atividade_nome,
      medido_em: medidoEm,
      pede_produto: Boolean(etapa.tipoAtividade?.pede_produto),
      pede_maquina: Boolean(etapa.tipoAtividade?.pede_maquina),
      pede_mao_de_obra: Boolean(etapa.tipoAtividade?.pede_mao_de_obra),
      produtos_previstos: (Array.isArray(etapa.produtos) ? etapa.produtos : []).map(comoProdutoPrevistoPublico),
      dias_apos_anterior: etapa.dias_apos_anterior,
      observacao: etapa.observacao ?? null,
      situacao: situacaoEtapa,
      data_conclusao: etapa.data_conclusao ?? null,
      motivo_pulo: etapa.motivo_pulo ?? null,
      data_prevista: andamento.etapas[indice]?.data_prevista ?? null,
      atraso_dias: andamento.etapas[indice]?.atraso_dias ?? null,
      feito_total: feito,
      custo: somarCustos(apontamentos.map((a) => a.custo)),
      falta_ha: medidoEm === 'HA' && areaTrabalhada !== null ? Math.max(0, arredondar(areaTrabalhada - feito)) : null,
      pode: {
        lancar: aberto && emAberto,
        pular: aberto && situacaoEtapa === 'PENDENTE' && apontamentos.length === 0,
        reabrir: mexivel && situacaoEtapa === 'FEITA',
        desfazer_pulo: mexivel && situacaoEtapa === 'PULADA',
      },
      apontamentos,
    };
  });
  const proxima = andamento.proxima_indice === null || situacao === 'CANCELADO' ? null : publicas[andamento.proxima_indice];
  return {
    id: registro.id,
    empresa_id: registro.empresa_id,
    area_id: registro.area_id,
    area_nome: registro.area_nome,
    setor_id: registro.area?.setor_id ?? null,
    setor_nome: registro.area?.setor_nome ?? null,
    area_tamanho_ha: numeroOuNulo(registro.area?.tamanho_hectares),
    modelo_processo_id: registro.modelo_processo_id,
    modelo_processo_nome: registro.modelo_processo_nome,
    data_inicio: dataInicio,
    area_trabalhada_ha: areaTrabalhada,
    situacao,
    motivo_cancelamento: registro.motivo_cancelamento ?? null,
    observacao: registro.observacao ?? null,
    hoje: hoje ?? null,
    quantidade_etapas: etapas.length,
    fim_previsto: andamento.fim_previsto,
    atraso_dias: situacao === 'ABERTO' ? andamento.atraso_dias : 0,
    proxima_etapa: proxima
      ? { id: proxima.id, ordem: proxima.ordem, tipo_atividade_nome: proxima.tipo_atividade_nome, data_prevista: proxima.data_prevista, atraso_dias: proxima.atraso_dias }
      : null,
    custo: custoDoProcesso(publicas, areaTrabalhada),
    pode_editar_apontamentos: aberto,
    pode_excluir_apontamentos: mexivel,
    etapas: publicas.map((etapa) => (situacao === 'ABERTO' ? etapa : { ...etapa, atraso_dias: null })),
    created_date: registro.createdAt instanceof Date ? registro.createdAt.toISOString() : registro.createdAt,
    updated_date: registro.updatedAt instanceof Date ? registro.updatedAt.toISOString() : registro.updatedAt,
  };
};

/**
 * A unidade da dose prevista. Sem unidade no pedido (cliente de antes), a gravada ou a de estoque, como sempre. A de
 * estoque (a efetiva ou a do cadastro, como o SACO legado) grava a do cadastro: dose na unidade de estoque. A mesma
 * unidade já gravada fica. Outra é a sigla de uma conversão ativa com uso em saída (as regras do lançamento); a dose
 * fica nessa unidade e o lançamento da etapa converte.
 * @param {any} produto com as conversões @param {string|null} unidade do pedido, em maiúsculas
 * @param {Record<string, any>|undefined} gravado @param {{ etapa?: number, etapa_id?: string, indice: number }} onde
 */
const unidadeDaDosePrevista = (produto, unidade, gravado, onde) => {
  const doCadastro = produto.unidade_principal_estoque || 'KG';
  if (!unidade) return gravado?.unidade ?? doCadastro;
  if (unidade === doCadastro || unidade === unidadeEstoqueEfetiva(produto)) return doCadastro;
  if (gravado?.unidade && unidade === gravado.unidade) return gravado.unidade;
  const erro = (/** @type {string} */ reason, /** @type {string} */ mensagem, extra = {}) =>
    new AppError('PROCESSO_AREA_INVALIDO', `${onde.etapa ? `etapa ${onde.etapa}: ` : ''}${String(mensagem).replace('do lançamento', 'da dose prevista')}`, {
      details: { field: 'produtos', reason, ...extra, ...onde },
    });
  resolverUnidade(produto, unidade, { uso: 'venda', erro });
  return unidade;
};

/**
 * Os produtos previstos de UMA etapa do planejamento, conferidos: o tipo de atividade pede produto; no máximo 20;
 * dose maior que zero com até 4 casas (texto decimal); o mesmo produto uma vez só; produto deste cliente e da fazenda
 * do processo (outro cliente ou outra fazenda = "não encontrado", sem oráculo) e ativo. Um produto que JÁ estava
 * previsto na etapa e foi inativado depois continua (a troca da lista não obriga a tirá-lo) e guarda o nome e a
 * unidade que tinha. A recusa diz QUAL etapa e a linha (`indice`).
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} empresaId
 * @param {{ordem: number, id?: string, pede_produto: boolean}} etapa
 * @param {unknown} entrada lista de `{produto_id, dose_por_ha, unidade?}`
 * @param {Array<Record<string, any>>} [jaPrevistos] os produtos previstos gravados na etapa (na troca)
 * @returns {Promise<Array<{ordem: number, produto_id: string, produto_nome: string, unidade: string, dose_por_ha: string}>>}
 */
export const conferirProdutosPrevistos = async (tx, clienteId, empresaId, etapa, entrada, jaPrevistos = []) => {
  const lista = Array.isArray(entrada) ? entrada : [];
  if (lista.length === 0) return [];
  const onde = { etapa: etapa.ordem, ...(etapa.id ? { etapa_id: etapa.id } : {}) };
  if (!etapa.pede_produto) throw processoAreaInvalido('produto_nao_pedido', onde);
  if (lista.length > PRODUTOS_PREVISTOS_POR_ETAPA_MAX) throw processoAreaInvalido('produtos_previstos_demais', onde);
  const vistos = new Set();
  const pedidas = lista.map((item, indice) => {
    const produtoId = String(item?.produto_id ?? '').trim();
    const dose = String(item?.dose_por_ha ?? '').trim();
    if (!PADRAO_DOSE_PREVISTA.test(dose) || !(Number(dose) > 0)) throw processoAreaInvalido('produto_dose_invalida', { ...onde, indice });
    if (vistos.has(produtoId)) throw processoAreaInvalido('produto_repetido', { ...onde, indice });
    vistos.add(produtoId);
    const unidade = typeof item?.unidade === 'string' && item.unidade.trim() ? item.unidade.trim().toUpperCase() : null;
    return { produtoId, dose, unidade, indice };
  });
  const porId = new Map((await buscarProdutosPorId(tx, clienteId, [...vistos])).map((p) => [p.id, p]));
  const gravados = new Map(jaPrevistos.map((p) => [p.produto_id, p]));
  return pedidas.map(({ produtoId, dose, unidade, indice }, posicao) => {
    const produto = porId.get(produtoId);
    if (!produto || produto.empresa_id !== empresaId) throw processoAreaInvalido('produto_inexistente', { ...onde, indice });
    const gravado = gravados.get(produtoId);
    if (!produto.ativo && !gravado) throw processoAreaInvalido('produto_inativo', { ...onde, indice });
    return {
      ordem: posicao + 1,
      produto_id: produto.id,
      // O que já estava previsto guarda o nome e a unidade de quando foi previsto (nada é recalculado).
      produto_nome: gravado?.produto_nome ?? produto.nome_produto,
      unidade: unidadeDaDosePrevista(produto, unidade, gravado, { ...onde, indice }),
      dose_por_ha: dose,
    };
  });
};

/**
 * Os produtos do corpo do criar, separados por etapa do modelo (`etapa` = a ordem da etapa no modelo) e conferidos.
 * Etapa que o modelo não tem é recusada dizendo o número.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {string} empresaId
 * @param {Array<Record<string, any>>} etapasDoModelo @param {unknown} entrada
 * @returns {Promise<Map<number, Awaited<ReturnType<typeof conferirProdutosPrevistos>>>>}
 */
const produtosPrevistosDoCorpo = async (tx, clienteId, empresaId, etapasDoModelo, entrada) => {
  const lista = Array.isArray(entrada) ? entrada : [];
  /** @type {Map<number, Array<Record<string, any>>>} */
  const pedidosPorEtapa = new Map();
  for (const item of lista) {
    const ordem = Number(item?.etapa);
    if (!etapasDoModelo.some((e) => e.ordem === ordem)) throw processoAreaInvalido('produto_etapa_inexistente', { etapa: ordem });
    pedidosPorEtapa.set(ordem, [...(pedidosPorEtapa.get(ordem) ?? []), item]);
  }
  const resultado = new Map();
  for (const etapa of etapasDoModelo) {
    const pedidos = pedidosPorEtapa.get(etapa.ordem);
    if (!pedidos) continue;
    const linhas = await conferirProdutosPrevistos(tx, clienteId, empresaId, { ordem: etapa.ordem, pede_produto: Boolean(etapa.tipoAtividade?.pede_produto) }, pedidos);
    resultado.set(etapa.ordem, linhas);
  }
  return resultado;
};

/**
 * A área trabalhada: maior que zero e no máximo o tamanho do pasto.
 * @param {unknown} valor @param {unknown} tamanho @param {{area?: string|null, area_id?: string}} onde
 */
const exigirAreaTrabalhada = (valor, tamanho, onde) => {
  const n = Number(valor);
  const teto = Number(tamanho);
  if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(teto) || n > teto + 1e-9) {
    throw processoAreaInvalido('area_trabalhada_invalida', onde);
  }
  return n;
};

/** Violação do índice único parcial (corrida entre duas pessoas): a mesma recusa da conferência. @param {unknown} erro */
const eAberturaDuplicada = (erro) => erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === 'P2002';

/**
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{empresa_id?: string}} [filtros]
 */
export const listar = async (contexto, filtros = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarProcessosArea(auth.clienteId, { empresa_id: filtros.empresa_id });
  const empresaIds = [...new Set(registros.map((r) => r.empresa_id))];
  const fusos = new Map((empresaIds.length ? await buscarFusosDasEmpresas(auth.clienteId, empresaIds) : []).map((e) => [e.id, hojeNoFuso(e.fuso_horario)]));
  return registros.map((registro) => comoProcessoAreaPublico(registro, fusos.get(registro.empresa_id) ?? null));
};

/** D-PROD-874: planejamentos por página. */
export const LIMITE_DA_PAGINA = 100;
export const LIMITE_DA_PAGINA_MAXIMO = 500;
/** A resposta para antes disto (a Vercel recusa acima de 4,5 MB): a página sai com menos linhas e o cursor continua. */
export const BYTES_DA_PAGINA = 3_000_000;

/** O cursor é opaco para o app. @param {import('./paginaDeProcessos.js').CursorDeProcesso} lugar */
const codificarLugar = (lugar) => Buffer.from(JSON.stringify(lugar), 'utf8').toString('base64url');

/** @param {string|undefined} cursor @returns {import('./paginaDeProcessos.js').CursorDeProcesso|null} */
const lerLugar = (cursor) => {
  if (cursor === undefined) return null;
  try {
    const { i, a, d } = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (typeof i === 'string' && ID_DE_CURSOR.test(i) && typeof a === 'string' && typeof d === 'string') return { i, a, d };
  } catch {
    // cai na recusa abaixo
  }
  throw new AppError('REQUEST_VALIDATION_FAILED', 'cursor inválido', { details: { field: 'cursor', reason: 'formato' } });
};

/**
 * D-PROD-874 — a lista de planejamentos de uma fazenda em páginas. A busca, os filtros, a ordem e os totais são do
 * conjunto inteiro (lido em linhas curtas); completos, só os da página. `ordem: 'area'` é a da grade; `'lista'`, a da
 * lista inteira (`GET /processos-area`), para quem precisa de todos.
 *
 * `total` é o que passa nos filtros e na busca; `total_sem_busca`, o que passa só nos filtros. A primeira página traz
 * o `resumo` da fazenda inteira: as opções dos filtros e as áreas com planejamento aberto. O `custo` do resumo só diz que
 * há custo a mostrar, e sai com os outros valores para quem não tem "ver custos".
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{ empresa_id: string, situacao?: string, modelo?: string, setor?: string, atraso?: string, q?: string, ordem?: string, limit?: number, cursor?: string }} filtros
 * @param {{ bytes?: number }} [opcoes]
 */
export const listarPagina = async (contexto, filtros, { bytes = BYTES_DA_PAGINA } = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const lugar = lerLugar(filtros.cursor);
  const limite = Math.min(filtros.limit ?? LIMITE_DA_PAGINA, LIMITE_DA_PAGINA_MAXIMO);
  const [linhas, fusos] = await Promise.all([
    listarLinhasDosProcessos(auth.clienteId, filtros.empresa_id),
    buscarFusosDasEmpresas(auth.clienteId, [filtros.empresa_id]),
  ]);
  const hoje = hojeNoFuso(fusos[0]?.fuso_horario);
  const curtas = linhas.map((l) => ({ ...l, data_inicio: comoDataPura(l.data_inicio), atraso_dias: 0 }));

  let filtradas = curtas.filter((p) => casaNosFiltros(p, filtros));
  if (filtros.atraso === FILTRO_SO_ATRASADOS) {
    // Só o aberto atrasa: as etapas dos outros nem são lidas.
    const abertas = filtradas.filter((p) => p.situacao === 'ABERTO');
    const etapas = await listarEtapasParaOAtraso(auth.clienteId, abertas.map((p) => p.id));
    for (const p of abertas) {
      const dele = (etapas.get(p.id) ?? []).map((e) => ({ ...e, data_conclusao: comoDataPura(e.data_conclusao) }));
      p.atraso_dias = andamentoDoProcesso(p.data_inicio, dele, hoje, p.situacao).atraso_dias;
    }
    filtradas = filtradas.filter((p) => casaNoAtraso(p, filtros.atraso));
  }
  const buscadas = filtradas.filter((p) => casaNaBusca(p, filtros.q));
  const ordenadas = naOrdemPedida(buscadas, filtros.ordem);
  const comeco = comecoDaPagina(ordenadas, lugar, filtros.ordem);
  const daPagina = ordenadas.slice(comeco, comeco + limite);

  /** @type {ReturnType<typeof comoProcessoAreaPublico>[]} */
  const itens = [];
  let lidas = 0;
  let tamanho = 0;
  for (let i = 0; i < daPagina.length && tamanho < bytes; i += PROCESSOS_POR_BLOCO) {
    const bloco = daPagina.slice(i, i + PROCESSOS_POR_BLOCO);
    const publicos = new Map((await lerProcessosArea(auth.clienteId, bloco.map((p) => p.id))).map((r) => [r.id, comoProcessoAreaPublico(r, hoje)]));
    for (const { id } of bloco) {
      const publico = publicos.get(id);
      const pesa = publico ? Buffer.byteLength(JSON.stringify(publico)) : 0;
      if (itens.length && tamanho + pesa > bytes) {
        tamanho = bytes;
        break;
      }
      lidas += 1;
      if (!publico) continue; // excluído entre as duas leituras
      itens.push(publico);
      tamanho += pesa;
    }
  }
  const temMais = comeco + lidas < ordenadas.length;
  return {
    items: itens,
    next_cursor: temMais ? codificarLugar(lugarDoProcesso(ordenadas[comeco + lidas - 1])) : null,
    has_more: temMais,
    total: ordenadas.length,
    total_sem_busca: filtradas.length,
    limit: limite,
    ...(lugar ? {} : { dias_de_inicio: diasDeInicio(ordenadas), resumo: { ...resumoDosProcessos(curtas), custo: curtas.length > 0 } }),
  };
};

/**
 * Aplica o modelo nas áreas. Confere tudo antes de gravar e recusa dizendo QUAL etapa ou QUAL área.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{modelo_processo_id: string, area_ids: string[], data_inicio: string, area_trabalhada_ha?: number, observacao?: string|null,
 *   produtos?: Array<{etapa: number, produto_id: string, dose_por_ha: string}>}} entrada
 *   `produtos`: os produtos previstos digitados, pela ordem da etapa no modelo; valem para todas as áreas escolhidas.
 */
export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const areaIds = [...new Set(entrada.area_ids.map(String))];
  const temAreaTrabalhada = entrada.area_trabalhada_ha !== undefined && entrada.area_trabalhada_ha !== null;

  try {
    return await prisma.$transaction(async (tx) => {
      const modelo = await buscarModeloParaAplicar(tx, auth.clienteId, String(entrada.modelo_processo_id));
      if (!modelo) throw processoAreaInvalido('modelo_nao_encontrado');
      if (!modelo.ativo) throw processoAreaInvalido('modelo_inativo');
      if (modelo.etapas.length === 0) throw processoAreaInvalido('modelo_sem_etapas');
      const tipoInativo = modelo.etapas.find((etapa) => !etapa.tipoAtividade?.ativo);
      if (tipoInativo) throw processoAreaInvalido('tipo_inativo', { etapa: tipoInativo.ordem });

      if (temAreaTrabalhada && areaIds.length > 1) throw processoAreaInvalido('area_trabalhada_varias');

      const encontradas = new Map((await buscarAreasParaAplicar(tx, auth.clienteId, areaIds)).map((a) => [a.id, a]));
      const areas = areaIds.map((areaId) => {
        const area = encontradas.get(areaId);
        if (!area) throw processoAreaInvalido('area_nao_encontrada', { area_id: areaId });
        return area;
      });
      const empresaId = areas[0].empresa_id;
      for (const area of areas) {
        const onde = { area: area.nome, area_id: area.id };
        if (area.ativo === false) throw processoAreaInvalido('area_inativa', onde);
        if (area.empresa_id !== empresaId) throw processoAreaInvalido('area_outra_empresa', onde);
        if (!areaServeParaModelo(area.tipo_cultura, modelo.vale_para)) throw processoAreaInvalido('area_incompativel', onde);
        if (!(Number(area.tamanho_hectares) > 0)) throw processoAreaInvalido('area_sem_tamanho', onde);
        if (temAreaTrabalhada) exigirAreaTrabalhada(entrada.area_trabalhada_ha, area.tamanho_hectares, onde);
      }

      const abertos = await buscarAbertosDasAreas(tx, auth.clienteId, areaIds);
      if (abertos.length) {
        const [aberto] = abertos;
        throw processoAreaAbertoConflito({
          area: aberto.area_nome,
          area_id: aberto.area_id,
          processo_id: aberto.id,
          modelo: aberto.modelo_processo_nome,
          data_inicio: comoDataPura(aberto.data_inicio),
        });
      }

      // A cópia das etapas, igual para todas as áreas (todas da mesma fazenda). Nada de produto vem do modelo: os
      // produtos previstos são os digitados no corpo (uma cópia por área, na mesma transação).
      const produtosPorEtapa = await produtosPrevistosDoCorpo(tx, auth.clienteId, empresaId, modelo.etapas, entrada.produtos);
      const etapas = modelo.etapas.map((etapa) => ({
        ordem: etapa.ordem,
        tipo_atividade_id: etapa.tipo_atividade_id,
        tipo_atividade_nome: etapa.tipoAtividade?.nome ?? etapa.tipo_atividade_nome,
        dias_apos_anterior: etapa.ordem === 1 ? 0 : etapa.dias_apos_anterior,
        observacao: etapa.observacao ?? null,
        produtos: produtosPorEtapa.get(etapa.ordem) ?? [],
      }));

      const criados = [];
      for (const area of areas) {
        const id = await inserirProcessoArea(
          tx,
          {
            cliente_id: auth.clienteId,
            empresa_id: area.empresa_id,
            area_id: area.id,
            area_nome: area.nome,
            modelo_processo_id: modelo.id,
            modelo_processo_nome: modelo.nome,
            data_inicio: paraBanco(entrada.data_inicio),
            area_trabalhada_ha: temAreaTrabalhada ? Number(entrada.area_trabalhada_ha) : area.tamanho_hectares,
            situacao: 'ABERTO',
            observacao: textoOuNulo(entrada.observacao) ?? null,
          },
          etapas
        );
        const publico = comoProcessoAreaPublico(await buscarProcessoArea(auth.clienteId, id, tx), await hojeParaMostrar(tx, auth.clienteId, area.empresa_id));
        await registrarEvento(contexto, { acao: 'create', entidade: 'ProcessoArea', entidadeId: id, dadosNovos: publico }, tx);
        criados.push(publico);
      }
      return criados;
    });
  } catch (erro) {
    if (eAberturaDuplicada(erro)) throw processoAreaAbertoConflito();
    throw erro;
  }
};

/**
 * O que já foi lançado no processo: a data do primeiro apontamento e o maior total em ha lançado numa etapa.
 * @param {Record<string, any>} registro
 */
const jaLancado = (registro) => {
  let primeiro = null;
  let maiorHa = 0;
  for (const etapa of registro.etapas ?? []) {
    let somaHa = 0;
    for (const a of etapa.apontamentos ?? []) {
      const data = comoDataPura(a.data);
      if (data && (primeiro === null || data < primeiro)) primeiro = data;
      if (a.medido_em === 'HA') somaHa += Number(a.quantidade);
    }
    maiorHa = Math.max(maiorHa, arredondar(somaHa));
  }
  return { primeiro, maiorHa };
};

/** Recusa mexer em processo que não está ABERTO, com a frase de cada caso. @param {Record<string, any>} processo */
export const exigirProcessoAberto = (processo) => {
  if (processo.situacao === 'CANCELADO') throw processoAreaInvalido('cancelado');
  if (processo.situacao === 'CONCLUIDO') throw processoAreaInvalido('concluido');
};

/**
 * Editar um processo ABERTO: só a data de início, a área trabalhada e a observação.
 * Mudar a data de início recalcula as datas previstas (elas não são gravadas).
 * ATIVIDADES-D: a data de início não fica depois do primeiro apontamento; a área trabalhada não fica abaixo do maior
 * total em ha já lançado numa etapa.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id
 * @param {{data_inicio?: string, area_trabalhada_ha?: number, observacao?: string|null}} entrada
 */
export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    await travarProcessoArea(tx, auth.clienteId, id);
    const anterior = await buscarProcessoArea(auth.clienteId, id, tx);
    if (!anterior) throw processoAreaNotFound();
    exigirProcessoAberto(anterior);
    const lancado = jaLancado(anterior);

    /** @type {Record<string, any>} */
    const campos = {};
    if (entrada.data_inicio !== undefined) {
      if (lancado.primeiro && entrada.data_inicio > lancado.primeiro) {
        throw processoAreaInvalido('inicio_depois_apontamento', { primeiro_apontamento: lancado.primeiro });
      }
      campos.data_inicio = paraBanco(entrada.data_inicio);
    }
    if (entrada.area_trabalhada_ha !== undefined) {
      const tamanho = (await buscarTamanhoDaArea(tx, auth.clienteId, anterior.area_id))?.tamanho_hectares;
      campos.area_trabalhada_ha = exigirAreaTrabalhada(entrada.area_trabalhada_ha, tamanho, { area: anterior.area_nome, area_id: anterior.area_id });
      if (campos.area_trabalhada_ha < lancado.maiorHa - 1e-9) {
        throw processoAreaInvalido('area_trabalhada_abaixo_lancado', { lancado_ha: lancado.maiorHa });
      }
    }
    if (entrada.observacao !== undefined) campos.observacao = textoOuNulo(entrada.observacao) ?? null;
    await atualizarProcessoAreaPorId(tx, auth.clienteId, id, { ...campos, updatedAt: new Date() });

    const hoje = await hojeParaMostrar(tx, auth.clienteId, anterior.empresa_id);
    const publico = comoProcessoAreaPublico(await buscarProcessoArea(auth.clienteId, id, tx), hoje);
    await registrarEvento(
      contexto,
      { acao: 'update', entidade: 'ProcessoArea', entidadeId: id, dadosAnteriores: comoProcessoAreaPublico(anterior, hoje), dadosNovos: publico },
      tx
    );
    return publico;
  });
};

/**
 * Troca a lista inteira de produtos previstos de uma etapa do planejamento (incluir, trocar a dose e tirar). Só com o
 * planejamento ABERTO e a etapa nem FEITA nem PULADA; as regras são as do criar (`conferirProdutosPrevistos`). Os
 * apontamentos já lançados não mudam.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {string} id @param {string} etapaId @param {{produtos?: Array<{produto_id: string, dose_por_ha: string}>}} entrada
 */
export const trocarProdutosPrevistos = async (contexto, id, etapaId, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    await travarProcessoArea(tx, auth.clienteId, id);
    const anterior = await buscarProcessoArea(auth.clienteId, id, tx);
    if (!anterior) throw processoAreaNotFound();
    exigirProcessoAberto(anterior);
    const etapa = (anterior.etapas ?? []).find((e) => e.id === etapaId);
    if (!etapa) throw processoAreaNotFound('etapa não encontrada neste planejamento');
    const onde = { etapa: etapa.ordem, etapa_id: etapa.id };
    if (etapa.situacao === 'FEITA') throw processoAreaInvalido('produtos_etapa_feita', onde);
    if (etapa.situacao === 'PULADA') throw processoAreaInvalido('produtos_etapa_pulada', onde);
    const jaPrevistos = Array.isArray(etapa.produtos) ? etapa.produtos : [];
    const linhas = await conferirProdutosPrevistos(
      tx,
      auth.clienteId,
      anterior.empresa_id,
      { ordem: etapa.ordem, id: etapa.id, pede_produto: Boolean(etapa.tipoAtividade?.pede_produto) },
      entrada?.produtos,
      jaPrevistos
    );
    await trocarProdutosPrevistosDaEtapa(tx, auth.clienteId, etapa.id, linhas);
    await atualizarProcessoAreaPorId(tx, auth.clienteId, id, { updatedAt: new Date() });

    const hoje = await hojeParaMostrar(tx, auth.clienteId, anterior.empresa_id);
    const publico = comoProcessoAreaPublico(await buscarProcessoArea(auth.clienteId, id, tx), hoje);
    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: 'ProcessoAreaEtapa',
        entidadeId: etapa.id,
        dadosAnteriores: { produtos_previstos: jaPrevistos.map(comoProdutoPrevistoPublico) },
        dadosNovos: { produtos_previstos: publico.etapas.find((e) => e.id === etapa.id)?.produtos_previstos ?? [] },
      },
      tx
    );
    return publico;
  });
};

/**
 * Cancelar: CANCELADO + motivo (obrigatório). Cancelado não volta nem é editado; a área fica livre para outro.
 * ATIVIDADES-D: cancelar com apontamento é permitido (o histórico fica). Concluído não é cancelado.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id
 * @param {{motivo?: string|null}} entrada
 */
export const cancelar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const motivo = textoOuNulo(entrada?.motivo);

  return prisma.$transaction(async (tx) => {
    await travarProcessoArea(tx, auth.clienteId, id);
    const anterior = await buscarProcessoArea(auth.clienteId, id, tx);
    if (!anterior) throw processoAreaNotFound();
    exigirProcessoAberto(anterior);
    if (!motivo) throw processoAreaInvalido('motivo_obrigatorio');
    await atualizarProcessoAreaPorId(tx, auth.clienteId, id, { situacao: 'CANCELADO', motivo_cancelamento: motivo });

    const hoje = await hojeParaMostrar(tx, auth.clienteId, anterior.empresa_id);
    const publico = comoProcessoAreaPublico(await buscarProcessoArea(auth.clienteId, id, tx), hoje);
    await registrarEvento(
      contexto,
      { acao: 'update', entidade: 'ProcessoArea', entidadeId: id, dadosAnteriores: comoProcessoAreaPublico(anterior, hoje), dadosNovos: publico },
      tx
    );
    return publico;
  });
};

/**
 * Excluir é permitido (aberto, concluído ou cancelado) enquanto o processo não tem apontamento; as etapas saem junto
 * (CASCADE). ATIVIDADES-D: com apontamento → DELETE_BLOCKED (o caminho é cancelar; a FK RESTRICT é a última barreira).
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id
 */
export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  await prisma.$transaction(async (tx) => {
    await travarProcessoArea(tx, auth.clienteId, id);
    const anterior = await buscarProcessoArea(auth.clienteId, id, tx);
    if (!anterior) throw processoAreaNotFound();
    if ((await vinculosQuePrendem(tx, auth.clienteId, 'ProcessoArea', anterior)).length) throw processoAreaDeleteBlocked(); // D-PROD-770
    await guardarNaLixeira(contexto, tx, { entidade: 'ProcessoArea', id });
    await excluirProcessoAreaPorId(tx, auth.clienteId, id);
    await registrarEvento(
      contexto,
      { acao: 'delete', entidade: 'ProcessoArea', entidadeId: id, dadosAnteriores: comoProcessoAreaPublico(anterior) },
      tx
    );
  });
};
