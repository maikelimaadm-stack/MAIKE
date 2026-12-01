/**
 * Serviço de Lote (P5.1, D-PROD-47).
 *
 * Tenant do `auth_context`; `numero_lote` por sequência na mesma transação;
 * caches (`setor_nome`, `area_*_nome`) derivados das FKs nativas na escrita.
 */

import { exigirVersaoEsperada, separarVersaoEsperada } from '../../shared/sincronizacao/versaoDoRegistro.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { consultarMudancas } from '../../shared/sincronizacao/mudancasIncrementais.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { reservarNumero, ESCOPO_TENANT } from '../sequencias/entidadeCodigoService.js';
import { AppError, loteNotFound, loteDeleteBlocked, loteUpdateBlocked, setorNotFound, areaNotFound } from '../../shared/errors/AppError.js';
import { avaliarExclusaoLote, MOTIVO_CONTA_A_PAGAR, TIPO_BLOQUEADO, TIPO_FISICA, TIPO_JA_EXCLUIDO, TIPO_LOGICA } from './loteExclusaoService.js';
import { origemDerivadaDeManejo, recusarLoteFabricadoPorManejo } from './loteOrigem.js';
import { criarComIdDoAparelho, foiExcluidoNoHistorico, idDoAparelhoDe } from '../../shared/idempotency/idDoAparelho.js';
import { ativacaoDaEmpresa, cancelarEntradaParaExclusao, registrarEntradaSeAtivo, travarAreasDoLoteNoLedger } from '../rebanhoLedger/rebanhoLedgerService.js';
import { buscarSetor } from '../setores/setorRepository.js';
import { contasDaCompra, rotuloDaEntrada, FORMAS_DE_PRECO } from './compraDaEntrada.js';
import { resumoDasLinhas } from './entradaDasLinhas.js';
import { buscarArea } from '../areas/areaPastagemRepository.js';
import { exigirFornecedorAssociavel } from '../fornecedores/fornecedorDominio.js';
import { pagamentoDoCorpo, gerarContaAPagarDaEntrada, contaAPagarAtiva } from './contaAPagarDaEntrada.js';
import {
  listarLotes,
  buscarLote,
  inserirLote,
  inserirLinhasDaEntrada,
  atualizarLotePorId,
  excluirLotePorId,
  marcarLoteExcluido,
  motivoBloqueioExclusaoLote,
  buscarLotePorIdEmQualquerTenant,
  MOTIVO_ORIGEM_NASCIMENTO,
  SELECAO,
} from './loteRepository.js';

export const ENTIDADE_SEQUENCIA = 'Lote';

export const escopoDaNumeracao = () => ESCOPO_TENANT;

const textoOuNulo = (valor) => {
  if (typeof valor !== 'string') return valor === undefined ? undefined : null;
  const limpo = valor.trim();
  return limpo === '' ? null : limpo;
};

const inteiroOuNulo = (valor) => {
  if (valor === undefined) return undefined;
  if (valor === null || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? Math.trunc(n) : null;
};

const decimalOuNulo = (valor) => {
  if (valor === undefined) return undefined;
  if (valor === null || valor === '') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
};

const comoNumero = (valor) => (valor === null || valor === undefined ? null : Number(valor));

const comoDataHoraIso = (valor) => (valor instanceof Date ? valor.toISOString() : valor ? String(valor) : null);

const comoDataIso = (valor) => {
  if (valor === null || valor === undefined) return null;
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  return String(valor).slice(0, 10);
};

/**
 * Etapa 2: as linhas da entrada (uma por categoria). Etapa 3B-2: toda entrada com cabeças tem linha gravada (as
 * antigas ganharam uma, das próprias colunas, na migration); sem linha, a entrada não tem cabeças.
 * @param {any} registro
 */
export const linhasDaEntrada = (registro) => {
  if (Array.isArray(registro?.linhas) && registro.linhas.length) {
    return registro.linhas.map((l) => ({
      ordem: l.ordem,
      categoria: l.categoria,
      sexo: l.sexo ?? null,
      categoria_manejo_id: l.categoria_manejo_id ?? null,
      categoria_manejo_nome: l.categoria_manejo_nome ?? null,
      cabecas: l.cabecas,
      peso_medio_kg: comoNumero(l.peso_medio_kg),
      peso_origem_medio_kg: comoNumero(l.peso_origem_medio_kg),
      raca: l.raca ?? null,
      idade_media_meses: l.idade_media_meses ?? null,
      sistema_produtivo: l.sistema_produtivo ?? null,
    }));
  }
  return [];
};

/**
 * Forma pública da entrada. Etapa 3B-2: os campos da entrada (`quantidade_entrada`, `categoria_entrada`,
 * `categoria_manejo_entrada_*`, `peso_entrada_kg`) saem das linhas — a resposta continua com os mesmos campos.
 * @param {any} registro
 */
export const comoLotePublico = (registro) => comoLotePublicoDe({ ...registro, ...resumoDasLinhas(linhasDaEntrada(registro)) });

/** @param {any} registro */
const comoLotePublicoDe = (registro) => ({
  id: registro.id,
  empresa_id: registro.empresa_id,
  numero_lote: registro.numero_lote,
  nome: registro.nome,
  identificador_nome: registro.identificador_nome ?? null,
  identificador_sigla: registro.identificador_sigla ?? null,
  identificador_cor: registro.identificador_cor ?? null,
  quantidade_cabecas: registro.quantidade_cabecas,
  quantidade_entrada: registro.quantidade_entrada,
  categoria: registro.categoria ?? null,
  categoria_entrada: registro.categoria_entrada ?? null,
  categoria_manejo_id: registro.categoria_manejo_id ?? null,
  categoria_manejo_nome: registro.categoria_manejo_nome ?? null,
  categoria_manejo_entrada_id: registro.categoria_manejo_entrada_id ?? null,
  categoria_manejo_entrada_nome: registro.categoria_manejo_entrada_nome ?? null,
  sexo: registro.sexo ?? null,
  peso_medio_kg: comoNumero(registro.peso_medio_kg),
  peso_entrada_kg: comoNumero(registro.peso_entrada_kg),
  setor_id: registro.setor_id ?? null,
  setor_nome: registro.setor_nome ?? null,
  area_entrada_id: registro.area_entrada_id ?? null,
  area_entrada_nome: registro.area_entrada_nome ?? null,
  area_atual_id: registro.area_atual_id ?? null,
  area_atual_nome: registro.area_atual_nome ?? null,
  sistema_produtivo: registro.sistema_produtivo ?? null,
  data_entrada: comoDataIso(registro.data_entrada),
  motivo_entrada: registro.motivo_entrada,
  origem: registro.origem ?? null,
  fornecedor_id: registro.fornecedor_id ?? null,
  fornecedor_nome: registro.fornecedor_nome ?? null,
  nota_fiscal: registro.nota_fiscal ?? null,
  chave_nfe: registro.chave_nfe ?? null,
  numero_gta: registro.numero_gta ?? null,
  cidade_origem: registro.cidade_origem ?? null,
  estado_origem: registro.estado_origem ?? null,
  valor_total_compra: comoNumero(registro.valor_total_compra),
  valor_por_cabeca: comoNumero(registro.valor_por_cabeca),
  valor_frete: comoNumero(registro.valor_frete),
  // Rebanho por pasto × categoria, etapa 2: a compra, as linhas por categoria, o rótulo automático e as contas
  peso_origem_total_kg: comoNumero(registro.peso_origem_total_kg),
  peso_chegada_total_kg: comoNumero(registro.peso_chegada_total_kg),
  preco_forma: registro.preco_forma ?? null,
  preco_valor: comoNumero(registro.preco_valor),
  valor_comissao: comoNumero(registro.valor_comissao),
  valor_outras_despesas: comoNumero(registro.valor_outras_despesas),
  divisor_arroba: comoNumero(registro.divisor_arroba),
  operacao_financeira_id: registro.operacao_financeira_id ?? null,
  linhas: linhasDaEntrada(registro),
  rotulo: rotuloDaEntrada(registro),
  contas: contasDaCompra({ ...registro, linhas: linhasDaEntrada(registro) }),
  motivo_ajuste: registro.motivo_ajuste ?? null,
  motivo_outros: registro.motivo_outros ?? null,
  excluido_em: comoDataHoraIso(registro.excluido_em),
  observacoes: registro.observacoes ?? null,
  status: registro.status,
  campos_personalizados: registro.campos_personalizados ?? {},
  created_date:
    registro.createdAt instanceof Date ? registro.createdAt.toISOString() : registro.createdAt,
  updated_date:
    registro.updatedAt instanceof Date ? registro.updatedAt.toISOString() : registro.updatedAt,
});

/**
 * Campos que o cadastro grava. Raça predominante e idade média (meses) saíram
 * do cadastro do lote (D-PROD-196): as colunas continuam no banco, com os
 * valores antigos, mas a API não as lê, não as devolve e ignora se vierem num
 * corpo (cliente antigo ou fila offline): só entra o que está nesta lista.
 */
const CAMPOS_EDITAVEIS = Object.freeze({
  empresa_id: (v) => textoOuNulo(v),
  nome: (v) => textoOuNulo(v),
  identificador_nome: (v) => textoOuNulo(v),
  identificador_sigla: (v) => textoOuNulo(v),
  identificador_cor: (v) => textoOuNulo(v),
  quantidade_cabecas: (v) => inteiroOuNulo(v),
  categoria: (v) => textoOuNulo(v),
  categoria_manejo_id: (v) => textoOuNulo(v),
  categoria_manejo_nome: (v) => textoOuNulo(v),
  sexo: (v) => textoOuNulo(v),
  peso_medio_kg: (v) => decimalOuNulo(v),
  setor_id: (v) => textoOuNulo(v),
  area_atual_id: (v) => textoOuNulo(v),
  sistema_produtivo: (v) => textoOuNulo(v),
  data_entrada: (v) => {
    if (v === undefined) return undefined;
    if (v === null || v === '') return null;
    const texto = String(v).slice(0, 10);
    return new Date(`${texto}T00:00:00.000Z`);
  },
  motivo_entrada: (v) => textoOuNulo(v),
  origem: (v) => textoOuNulo(v),
  fornecedor_id: (v) => textoOuNulo(v),
  fornecedor_nome: (v) => textoOuNulo(v),
  nota_fiscal: (v) => textoOuNulo(v),
  chave_nfe: (v) => textoOuNulo(v),
  numero_gta: (v) => textoOuNulo(v),
  cidade_origem: (v) => textoOuNulo(v),
  estado_origem: (v) => textoOuNulo(v),
  valor_total_compra: (v) => decimalOuNulo(v),
  valor_por_cabeca: (v) => decimalOuNulo(v),
  valor_frete: (v) => decimalOuNulo(v),
  peso_origem_total_kg: (v) => decimalOuNulo(v),
  peso_chegada_total_kg: (v) => decimalOuNulo(v),
  preco_forma: (v) => textoOuNulo(v),
  preco_valor: (v) => decimalOuNulo(v),
  valor_comissao: (v) => decimalOuNulo(v),
  valor_outras_despesas: (v) => decimalOuNulo(v),
  divisor_arroba: (v) => decimalOuNulo(v),
  motivo_ajuste: (v) => textoOuNulo(v),
  motivo_outros: (v) => textoOuNulo(v),
  observacoes: (v) => textoOuNulo(v),
  status: (v) => textoOuNulo(v),
  campos_personalizados: (v) => (v === undefined ? undefined : v && typeof v === 'object' ? v : {}),
  area_entrada_id: (v) => textoOuNulo(v),
});

/** @param {Record<string, unknown>} entrada */
export const camposDe = (entrada) => {
  /** @type {Record<string, unknown>} */
  const saida = {};
  for (const [campo, tratar] of Object.entries(CAMPOS_EDITAVEIS)) {
    if (!Object.prototype.hasOwnProperty.call(entrada, campo)) continue;
    const valor = tratar(entrada[campo]);
    if (valor !== undefined) saida[campo] = valor;
  }
  return saida;
};

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {string | null | undefined} setorId
 */
const resolverSetor = async (tx, clienteId, setorId) => {
  if (!setorId) return { setor_id: null, setor_nome: null };
  const setor = await buscarSetor(clienteId, setorId, tx);
  if (!setor) throw setorNotFound();
  return { setor_id: setorId, setor_nome: setor.nome };
};

/**
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {string | null | undefined} areaId
 */
const resolverArea = async (tx, clienteId, areaId) => {
  if (!areaId) return { id: null, nome: null };
  const area = await buscarArea(clienteId, areaId, tx);
  if (!area) throw areaNotFound();
  return { id: areaId, nome: area.nome };
};

/**
 * Campos que só o Cadastro de Lotes escreve (lançamento da entrada). Os manejos
 * do mapa nunca os enviam: escrevem saldo, status, área atual, categoria
 * atual, sexo, peso atual, nome e identificador.
 */
/** Campos que, numa empresa no ledger (D-PROD-107), só mudam por evento do mapa. */
const CAMPOS_OPERACIONAIS_NO_LEDGER = Object.freeze(new Set([
  'quantidade_cabecas', 'status', 'area_atual_id', 'categoria', 'categoria_manejo_id', 'categoria_manejo_nome', 'sexo', 'peso_medio_kg',
  // A data da entrada é a data do evento ENTRADA no ledger: não se reescreve por PATCH.
  'data_entrada', 'area_entrada_id',
]));

const CAMPOS_SO_DO_CADASTRO = Object.freeze(new Set([
  'setor_id', 'sistema_produtivo', 'data_entrada',
  'motivo_entrada', 'motivo_ajuste', 'motivo_outros', 'origem', 'fornecedor_id', 'fornecedor_nome',
  'nota_fiscal', 'chave_nfe', 'numero_gta', 'cidade_origem', 'estado_origem',
  'valor_total_compra', 'valor_por_cabeca', 'valor_frete', 'observacoes', 'campos_personalizados',
]));

/**
 * O lote já tem algo depois da entrada? (D-PROD-87). Devolve o motivo
 * estável ou `null`. Vale para editar o lançamento e para excluir:
 * - gerado por manejo: as cabeças vieram de outro lote;
 * - registro vinculado (movimentação, suplementação, tarefa, manejo técnico);
 * - estado divergente da entrada: o lote recebeu ou perdeu cabeças, mudou de
 *   área ou de categoria. Cobre o destino de uma unificação, que não tem
 *   registro próprio que o cite.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {Record<string, any>} lote
 * @returns {Promise<string | null>}
 */
const motivoDeHistoricoDoLote = async (tx, clienteId, lote) => {
  if (origemDerivadaDeManejo(lote.origem)) return 'lote_gerado_por_manejo';
  const vinculo = await motivoBloqueioExclusaoLote(tx, clienteId, lote.id);
  if (vinculo) return vinculo;
  const divergiu =
    lote.quantidade_cabecas !== lote.quantidade_entrada ||
    (lote.area_atual_id ?? null) !== (lote.area_entrada_id ?? null) ||
    (Boolean(lote.categoria_manejo_entrada_id) && lote.categoria_manejo_id !== lote.categoria_manejo_entrada_id);
  return divergiu ? 'lote_com_manejo' : null;
};

/** @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto */
export const listar = async (contexto) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registros = await listarLotes(auth.clienteId);
  return registros.map(comoLotePublico);
};

/**
 * D-PROD-309 — o que mudou nos lotes desde a última sincronização do aparelho (o lote
 * excluído logicamente sai da lista: vem em `excluidos`).
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {{desde?: string, cursor?: string, limite?: number}} query
 */
export const mudancas = async (contexto, query) => {
  const auth = exigirAuthContext(contexto?.auth);
  return consultarMudancas({
    clienteId: auth.clienteId,
    query,
    modelo: 'entradaAnimais',
    entidadeAuditoria: 'Lote',
    // Etapa 3B-2 (D-PROD-411): o que entrou vem das linhas — a leitura da sincronização as traz junto.
    selecao: SELECAO,
    publico: comoLotePublico,
    // Etapa 3A: a origem NASCIMENTO fica por trás (não é entrada digitada): o aparelho a recebe como excluída.
    excluido: (r) => Boolean(/** @type {any} */ (r).excluido_em) || /** @type {any} */ (r).motivo_entrada === MOTIVO_ORIGEM_NASCIMENTO,
  });
};

/** Etapa 2: no máximo tantas categorias numa entrada. */
export const MAX_LINHAS_DA_ENTRADA = 30;

/** @param {string} code @param {string} message @param {Record<string, unknown>} [details] */
const recusaEntrada = (code, message, details = {}) => new AppError(code, message, { details });

/**
 * Etapa 2: as linhas da entrada que vieram no corpo (uma por categoria), já conferidas. Sem `linhas` no corpo (app
 * antigo ou fila offline antiga), devolve [] e a entrada segue como antes (uma categoria nas colunas do cabeçalho).
 * @param {unknown} bruto
 */
export const linhasDoCorpo = (bruto) => {
  if (bruto === undefined || bruto === null) return [];
  if (!Array.isArray(bruto) || !bruto.length) throw recusaEntrada('ENTRADA_SEM_LINHAS', 'informe ao menos uma categoria com cabeças');
  if (bruto.length > MAX_LINHAS_DA_ENTRADA) throw recusaEntrada('ENTRADA_LINHAS_DEMAIS', `no máximo ${MAX_LINHAS_DA_ENTRADA} categorias por entrada`);
  const vistas = new Set();
  return bruto.map((l, i) => {
    const linha = /** @type {Record<string, unknown>} */ (l && typeof l === 'object' ? l : {});
    const categoria = textoOuNulo(linha.categoria);
    if (!categoria) throw recusaEntrada('ENTRADA_LINHA_SEM_CATEGORIA', `a linha ${i + 1} precisa de categoria`, { linha: i });
    const cabecas = inteiroOuNulo(linha.cabecas);
    if (!(cabecas > 0)) throw recusaEntrada('ENTRADA_LINHA_SEM_CABECAS', `a linha ${i + 1} precisa de cabeças`, { linha: i });
    const peso = decimalOuNulo(linha.peso_medio_kg) ?? null;
    const pesoOrigem = decimalOuNulo(linha.peso_origem_medio_kg) ?? null;
    if ((peso !== null && !(Number(peso) > 0)) || (pesoOrigem !== null && !(Number(pesoOrigem) > 0))) {
      throw recusaEntrada('ENTRADA_LINHA_PESO_INVALIDO', `o peso da linha ${i + 1} tem de ser maior que zero`, { linha: i });
    }
    const cmId = textoOuNulo(linha.categoria_manejo_id) ?? null;
    // a mesma categoria (e categoria de manejo) duas vezes na mesma entrada seria o mesmo grupo: some as cabeças
    const chave = `${String(categoria).toLowerCase()}|${cmId ?? ''}`;
    if (vistas.has(chave)) throw recusaEntrada('ENTRADA_LINHA_REPETIDA', `a categoria "${categoria}" aparece duas vezes`, { linha: i });
    vistas.add(chave);
    const idade = inteiroOuNulo(linha.idade_media_meses) ?? null;
    return {
      categoria,
      sexo: textoOuNulo(linha.sexo) ?? null,
      categoria_manejo_id: cmId,
      categoria_manejo_nome: textoOuNulo(linha.categoria_manejo_nome) ?? null,
      cabecas,
      peso_medio_kg: peso,
      peso_origem_medio_kg: pesoOrigem,
      raca: textoOuNulo(linha.raca) ?? null,
      idade_media_meses: idade !== null && idade >= 0 ? idade : null,
      sistema_produtivo: textoOuNulo(linha.sistema_produtivo) ?? null,
    };
  });
};

/**
 * Etapa 2: o cabeçalho que as colunas antigas guardam, tirado das linhas (as colunas saem na etapa 3): cabeças = soma;
 * categoria, sexo, categoria de manejo e sistema = os da primeira linha; peso = médio ponderado (vazio se faltar).
 * @param {Array<Record<string, any>>} linhas
 */
/** @returns {Record<string, any>} */
const cabecalhoDasLinhas = (linhas) => {
  const total = linhas.reduce((t, l) => t + l.cabecas, 0);
  const comPeso = linhas.every((l) => l.peso_medio_kg !== null);
  const peso = comPeso && total > 0 ? linhas.reduce((t, l) => t + Number(l.peso_medio_kg) * l.cabecas, 0) / total : null;
  const [p] = linhas;
  return {
    quantidade_cabecas: total,
    categoria: p.categoria,
    categoria_manejo_id: p.categoria_manejo_id,
    categoria_manejo_nome: p.categoria_manejo_nome,
    sexo: p.sexo,
    peso_medio_kg: peso === null ? null : Math.round(peso * 10000) / 10000,
    sistema_produtivo: p.sistema_produtivo,
  };
};

/**
 * Etapa 3B-2: a linha única de um corpo no formato antigo (uma categoria nas colunas do cabeçalho). Sem cabeças, sem
 * linha. Sem categoria (cadastro antigo), a linha guarda a categoria vazia — a mesma regra da migration.
 * @param {Record<string, any>} campos
 */
export const linhaDasColunas = (campos) => {
  const cabecas = Number(campos.quantidade_cabecas);
  if (!(Number.isInteger(cabecas) && cabecas > 0)) return [];
  const peso = campos.peso_medio_kg === null || campos.peso_medio_kg === undefined ? null : Number(campos.peso_medio_kg);
  return [{
    categoria: campos.categoria ?? '',
    sexo: campos.sexo ?? null,
    categoria_manejo_id: campos.categoria_manejo_id ?? null,
    categoria_manejo_nome: campos.categoria_manejo_nome ?? null,
    cabecas,
    peso_medio_kg: peso !== null && peso > 0 ? peso : null,
    peso_origem_medio_kg: null,
    raca: null,
    idade_media_meses: null,
    sistema_produtivo: campos.sistema_produtivo ?? null,
  }];
};

/**
 * Etapa 2: confere a compra (forma do preço) e preenche o valor total e o valor por cabeça a partir dela.
 * @param {Record<string, unknown>} campos @param {Array<Record<string, any>>} linhas
 */
export const conferirCompra = (campos, linhas) => {
  if (campos.preco_forma !== undefined && campos.preco_forma !== null && !FORMAS_DE_PRECO.includes(String(campos.preco_forma))) {
    throw recusaEntrada('ENTRADA_PRECO_FORMA_INVALIDA', 'forma do preço: por cabeça, por @, por kg ou total', { field: 'preco_forma' });
  }
  for (const campo of ['preco_valor', 'valor_comissao', 'valor_outras_despesas', 'peso_origem_total_kg', 'peso_chegada_total_kg']) {
    if (campos[campo] !== undefined && campos[campo] !== null && Number(campos[campo]) < 0) {
      throw recusaEntrada('ENTRADA_VALOR_NEGATIVO', 'valores e pesos não podem ser negativos', { field: campo });
    }
  }
  if (campos.divisor_arroba !== undefined && campos.divisor_arroba !== null && !(Number(campos.divisor_arroba) > 0)) {
    throw recusaEntrada('ENTRADA_DIVISOR_ARROBA_INVALIDO', 'o divisor da arroba tem de ser maior que zero', { field: 'divisor_arroba' });
  }
  if (!campos.preco_forma || campos.preco_valor === undefined || campos.preco_valor === null) return {};
  const contas = contasDaCompra(/** @type {any} */ ({ ...campos, linhas, cabecas: Number(campos.quantidade_cabecas) || 0 }));
  if (contas.preco_total === null) {
    throw recusaEntrada('ENTRADA_PRECO_SEM_PESO', 'para o preço por @ ou por kg, informe o peso', { field: 'preco_forma' });
  }
  return { valor_total_compra: contas.preco_total, valor_por_cabeca: contas.preco_por_cabeca };
};

/** Etapa 2: campos da compra que mexem no valor (forma, valor, pesos, despesas, divisor). */
export const CAMPOS_DA_COMPRA = Object.freeze(['preco_forma', 'preco_valor', 'peso_origem_total_kg', 'peso_chegada_total_kg', 'valor_frete', 'valor_comissao', 'valor_outras_despesas', 'divisor_arroba']);
/** Com conta a pagar ativa, a entrada não muda no que a conta copiou (fornecedor, data, cabeças, valores). */
const CAMPOS_TRAVADOS_PELA_CONTA = new Set(['fornecedor_id', 'data_entrada', 'quantidade', 'quantidade_cabecas', 'quantidade_entrada', 'peso_entrada_kg', 'valor_total_compra', 'valor_por_cabeca', ...CAMPOS_DA_COMPRA]);

/** Mesmo valor guardado (Decimal, Date, número ou texto), sem diferença espúria de formato. */
const mesmoValor = (a, b) => {
  const norm = (v) => {
    if (v === null || v === undefined || v === '') return null;
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    const t = typeof v === 'object' ? String(v) : String(v);
    if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
    const n = Number(t);
    return Number.isFinite(n) ? n : t;
  };
  return norm(a) === norm(b);
};

/**
 * Etapa 2: recusa mudar o que a conta a pagar copiou enquanto ela vale na Central (cancelada lá, libera).
 * @param {any} tx @param {string} clienteId @param {Record<string, any>} lote @param {Record<string, any>} mudancas
 */
export const exigirSemContaAPagarAtiva = async (tx, clienteId, lote, mudancas) => {
  if (!lote?.operacao_financeira_id) return;
  // O app reenvia a compra inteira em toda edição: só conta o que mudou de verdade.
  const campos = Object.keys(mudancas).filter((k) => CAMPOS_TRAVADOS_PELA_CONTA.has(k) && !mesmoValor(lote[k], mudancas[k]));
  if (!campos.length) return;
  const conta = await contaAPagarAtiva(tx, clienteId, lote.operacao_financeira_id);
  if (!conta) return;
  throw new AppError('ENTRADA_COM_CONTA_A_PAGAR', 'esta entrada tem conta a pagar na Central de Lançamentos; cancele ou exclua o lançamento lá antes de mudar fornecedor, data, cabeças ou valores', {
    details: { id: lote.id, campos, operacao_financeira_id: conta.id, numero: conta.numero },
  });
};

/** Etapa 2: com conta a pagar, a transação da entrada tem o fôlego da confirmação da Central (TX_EFEITO). */
const TX_COM_CONTA_A_PAGAR = Object.freeze({ maxWait: 10000, timeout: 30000 });

/** Nome do fornecedor cadastrado (para o rótulo/descrição quando o corpo não trouxe `fornecedor_nome`). */
const nomeDoFornecedor = async (tx, clienteId, fornecedorId) =>
  fornecedorId
    ? (await tx.fornecedor.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: String(fornecedorId) } }, select: { nome: true } }))?.nome ?? null
    : null;

/** @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {Record<string, unknown>} entrada */
export const criar = async (contexto, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const doCorpo = linhasDoCorpo(entrada?.linhas);
  /** @type {Record<string, any>} */
  const campos = { ...camposDe(entrada), ...(doCorpo.length ? cabecalhoDasLinhas(doCorpo) : {}) };
  // Etapa 3B-2: o que entrou mora nas linhas. Corpo sem `linhas` (app antigo ou fila offline antiga): a categoria das
  // colunas vira a linha única, como as entradas antigas na migration.
  const linhas = doCorpo.length ? doCorpo : linhaDasColunas(campos);
  if (!(Number(campos.quantidade_cabecas) >= 0) || campos.quantidade_cabecas === null || campos.quantidade_cabecas === undefined) {
    throw recusaEntrada('ENTRADA_SEM_LINHAS', 'informe ao menos uma categoria com cabeças');
  }
  Object.assign(campos, conferirCompra(campos, linhas));
  // Etapa 2: pagamento da compra (opcional) conferido antes da transação; a conta a pagar nasce nela.
  const pagamento = pagamentoDoCorpo(entrada?.pagamento, campos, linhas);
  // PR174-R4: cadastro só de ENTRADAS — origem de manejo (lote derivado) não é cadastrável.
  if (origemDerivadaDeManejo(campos.origem)) recusarLoteFabricadoPorManejo({ origem: campos.origem });

  // D-PROD-308: id gerado no aparelho — repetir a criação devolve o mesmo lote (sem segunda
  // entrada no rebanho nem segunda numeração). Etapa 2: nem segunda conta a pagar — a repetição devolve o lote
  // existente antes de qualquer escrita, e a corrida perde na unique do id, desfazendo a transação inteira.
  const { registro } = await criarComIdDoAparelho({
    id: idDoAparelhoDe(entrada?.id),
    clienteId: auth.clienteId,
    entidade: 'Lote',
    buscar: async (id) => {
      const lote = await buscarLotePorIdEmQualquerTenant(id);
      if (lote) return { cliente_id: lote.cliente_id, excluido: Boolean(lote.excluido_em), registro: comoLotePublico(lote) };
      // Lote sem histórico é apagado de vez (exclusão física): o histórico de auditoria diz.
      return (await foiExcluidoNoHistorico(auth.clienteId, 'Lote', id))
        ? { cliente_id: auth.clienteId, excluido: true, registro: null }
        : null;
    },
    criar: (id) => criarNaTransacao(contexto, auth, prisma, campos, id, linhas, pagamento),
  });
  return registro;
};

/**
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto
 * @param {import('../../shared/auth/authContext.js').AuthContext} auth
 * @param {ReturnType<typeof getPrismaClient>} prisma
 * @param {Record<string, unknown>} campos
 * @param {string|null} idDoAparelho
 * @param {Array<Record<string, any>>} [linhas] etapa 2: as linhas por categoria (vazio = entrada no formato antigo)
 * @param {ReturnType<typeof pagamentoDoCorpo>} [pagamento] etapa 2: o pagamento da compra (conta a pagar, se a empresa usa o financeiro)
 */
const criarNaTransacao = async (contexto, auth, prisma, campos, idDoAparelho, linhas = [], pagamento = null) => {
  const criado = await prisma.$transaction(async (tx) => {
    const empresaId = String(campos.empresa_id);
    // Etapa 2: várias categorias numa entrada só no rebanho por lançamentos (cada linha vira um grupo no pasto).
    if (linhas.length > 1 && !(await ativacaoDaEmpresa(tx, auth.clienteId, empresaId))) {
      throw new AppError('ENTRADA_VARIAS_CATEGORIAS_SEM_LEDGER', 'esta fazenda ainda não usa o rebanho por lançamentos: cadastre uma categoria por entrada', {
        details: { empresa_id: empresaId },
      });
    }
    const quantidade = Number(campos.quantidade_cabecas);
    const motivo = String(campos.motivo_entrada);

    const setorId =
      campos.setor_id === undefined || campos.setor_id === null
        ? null
        : String(campos.setor_id);
    const areaEntradaId =
      campos.area_entrada_id === undefined || campos.area_entrada_id === null
        ? null
        : String(campos.area_entrada_id);
    const areaAtualIdRaw =
      campos.area_atual_id === undefined || campos.area_atual_id === null
        ? areaEntradaId
        : String(campos.area_atual_id);

    const setor = await resolverSetor(tx, auth.clienteId, setorId);
    const areaEntrada = await resolverArea(tx, auth.clienteId, areaEntradaId);
    const areaAtual = await resolverArea(tx, auth.clienteId, areaAtualIdRaw);
    // B4/R2 (D-PROD-146): vínculo novo só com fornecedor ativo, da empresa, com papel fornecedor.
    if (campos.fornecedor_id) await exigirFornecedorAssociavel(tx, auth.clienteId, empresaId, String(campos.fornecedor_id));

    // Etapa 2: a conta a pagar da compra, pelos núcleos da Central de Lançamentos, nesta mesma transação
    // (empresa sem perfil financeiro → null: a entrada só guarda o custo).
    const operacaoFinanceiraId = pagamento
      ? await gerarContaAPagarDaEntrada(tx, contexto, {
        clienteId: auth.clienteId,
        empresaId,
        fornecedorId: campos.fornecedor_id ? String(campos.fornecedor_id) : null,
        descricao: rotuloDaEntrada({ ...campos, fornecedor_nome: campos.fornecedor_nome || (await nomeDoFornecedor(tx, auth.clienteId, campos.fornecedor_id)) }),
        pagamento,
      })
      : null;

    const numero = await reservarNumero(tx, {
      clienteId: auth.clienteId,
      entidade: ENTIDADE_SEQUENCIA,
      escopoTipo: escopoDaNumeracao(),
    });
    // Etapa 2: ninguém digita nome de lote — sem nome no corpo, vale o rótulo automático da entrada.
    const nome = String(campos.nome || rotuloDaEntrada({ ...campos, numero_lote: String(numero) }));

    const categoria = campos.categoria ?? null;
    const categoriaManejoId = campos.categoria_manejo_id ?? null;
    const categoriaManejoNome = campos.categoria_manejo_nome ?? null;
    const pesoMedio = campos.peso_medio_kg ?? null;

    const registro = await inserirLote(tx, {
      ...(idDoAparelho ? { id: idDoAparelho } : {}),
      cliente_id: auth.clienteId,
      empresa_id: empresaId,
      numero_lote: String(numero),
      nome,
      identificador_nome: campos.identificador_nome ?? null,
      identificador_sigla: campos.identificador_sigla ?? null,
      identificador_cor: campos.identificador_cor ?? null,
      quantidade_cabecas: quantidade,
      categoria,
      categoria_manejo_id: categoriaManejoId,
      categoria_manejo_nome: categoriaManejoNome,
      sexo: campos.sexo ?? null,
      peso_medio_kg: pesoMedio,
      setor_id: setor.setor_id,
      setor_nome: setor.setor_nome,
      area_entrada_id: areaEntrada.id,
      area_entrada_nome: areaEntrada.nome,
      area_atual_id: areaAtual.id,
      area_atual_nome: areaAtual.nome,
      sistema_produtivo: campos.sistema_produtivo ?? null,
      data_entrada: campos.data_entrada ?? null,
      motivo_entrada: motivo,
      origem: campos.origem ?? null,
      fornecedor_id: campos.fornecedor_id ?? null,
      fornecedor_nome: campos.fornecedor_nome ?? null,
      nota_fiscal: campos.nota_fiscal ?? null,
      chave_nfe: campos.chave_nfe ?? null,
      numero_gta: campos.numero_gta ?? null,
      cidade_origem: campos.cidade_origem ?? null,
      estado_origem: campos.estado_origem ?? null,
      valor_total_compra: campos.valor_total_compra ?? null,
      valor_por_cabeca: campos.valor_por_cabeca ?? null,
      valor_frete: campos.valor_frete ?? null,
      peso_origem_total_kg: campos.peso_origem_total_kg ?? null,
      peso_chegada_total_kg: campos.peso_chegada_total_kg ?? null,
      preco_forma: campos.preco_forma ?? null,
      preco_valor: campos.preco_valor ?? null,
      valor_comissao: campos.valor_comissao ?? null,
      valor_outras_despesas: campos.valor_outras_despesas ?? null,
      divisor_arroba: campos.divisor_arroba ?? null,
      operacao_financeira_id: operacaoFinanceiraId,
      motivo_ajuste: campos.motivo_ajuste ?? null,
      motivo_outros: campos.motivo_outros ?? null,
      observacoes: campos.observacoes ?? null,
      status: campos.status ?? 'Ativo',
      campos_personalizados: campos.campos_personalizados ?? {},
    });

    // Etapa 2: as linhas por categoria (a entrada é relida com elas). Etapa 3B-2: sempre gravadas (corpo antigo = uma).
    const comLinhas = linhas.length ? await inserirLinhasDaEntrada(tx, registro, linhas) : registro;
    const publico = comoLotePublico(comLinhas);

    await registrarEvento(
      contexto,
      {
        acao: 'create',
        entidade: 'Lote',
        entidadeId: registro.id,
        dadosNovos: publico,
      },
      tx
    );

    // R2E-P1 (D-PROD-107): empresa no ledger → o cadastro é a ENTRADA (evento + posição), na mesma transação.
    await registrarEntradaSeAtivo(tx, contexto, comLinhas);

    return publico;
  }, pagamento ? TX_COM_CONTA_A_PAGAR : undefined);

  return criado;
};

/**
 * Campos de saldo e posição: o navegador envia valor ABSOLUTO calculado a partir
 * de uma leitura. Sem conferir essa leitura, um PATCH obsoleto desfaz um
 * cancelamento ou manejo que acabou de acontecer (R2A-R1, D-PROD-99a).
 */
export const CAMPOS_COM_ESTADO_ESPERADO = Object.freeze(['quantidade_cabecas', 'status', 'area_atual_id', 'categoria']);

const comparavel = (valor) => (valor === undefined || valor === null || valor === '' ? null : typeof valor === 'number' ? valor : String(valor));

/**
 * Para cada campo de saldo/posição que o PATCH MUDA, exige `estado_esperado`
 * com o valor lido antes; diferente do atual → LOTE_ESTADO_CONFLITO (nada
 * gravado). Campo enviado igual ao atual não exige nada.
 */
const exigirEstadoEsperado = (anterior, patch, esperado) => {
  const mudados = CAMPOS_COM_ESTADO_ESPERADO.filter(
    (campo) => Object.prototype.hasOwnProperty.call(patch, campo) && comparavel(patch[campo]) !== comparavel(anterior[campo])
  );
  if (!mudados.length) return;
  const divergentes = mudados.filter(
    (campo) =>
      !esperado || typeof esperado !== 'object' || !Object.prototype.hasOwnProperty.call(esperado, campo) || comparavel(esperado[campo]) !== comparavel(anterior[campo])
  );
  if (divergentes.length) {
    throw new AppError('LOTE_ESTADO_CONFLITO', 'o lote mudou desde a leitura; recarregue e refaça', {
      details: { campos: divergentes, atual: Object.fromEntries(divergentes.map((c) => [c, anterior[c] ?? null])) },
    });
  }
};

/** @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id @param {Record<string, unknown>} entrada */
export const atualizar = async (contexto, id, entrada) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    // R2A-R1 (D-PROD-99a): trava e relê dentro da transação, para o
    // compare-and-swap abaixo valer contra cancelamento e manejo concorrentes.
    // FOR NO KEY UPDATE: serializa os escritores do lote sem bloquear o KEY SHARE
    // das FKs (ex.: posição do ledger que cita o lote) — R2E-P1, sem deadlock.
    await tx.$queryRaw`SELECT id FROM "CADANIMAIS" WHERE cliente_id = ${auth.clienteId} AND id = ${id} FOR NO KEY UPDATE`;
    const anterior = await buscarLote(auth.clienteId, id, tx);
    // Lote excluído logicamente (MAIKE-LOTES-R1) não volta a ser editável.
    if (!anterior || anterior.excluido_em) throw loteNotFound();
    // D-PROD-316: a versão que a pessoa viu ainda é a atual (sob a trava da linha), senão 409 com quem alterou.
    // D-PROD-342: com o pedido, a repetição da MESMA edição (resposta perdida com o sinal fraco) não é conflito.
    await exigirVersaoEsperada(tx, { clienteId: auth.clienteId, entidade: 'Lote', registro: anterior, versaoEsperada: separarVersaoEsperada(entrada).versaoEsperada, rotulo: 'O lote', pedido: camposDe(entrada) });

    const campos = camposDe(entrada);
    /** @type {Record<string, unknown>} */
    const patch = { ...campos };

    // R2E-P1 (D-PROD-107): no ledger, o Lote é só o cadastro da entrada. Saldo,
    // área, status e classificação mudam por evento, nunca por PATCH; e o
    // lançamento da entrada só é editável enquanto não houver fato além dela.
    const noLedger = await ativacaoDaEmpresa(tx, auth.clienteId, anterior.empresa_id);
    if (noLedger) {
      const operacionais = Object.keys(patch).filter((k) => CAMPOS_OPERACIONAIS_NO_LEDGER.has(k));
      if (operacionais.length) {
        throw new AppError('REBANHO_LEDGER_SALDO_SOMENTE_POR_EVENTO', 'no ledger, saldo, área, status e classificação mudam só por evento do mapa', {
          details: { id, campos: operacionais },
        });
      }
    }
    exigirEstadoEsperado(anterior, patch, entrada?.estado_esperado);

    // Editar o lançamento da entrada só antes de qualquer movimentação, manejo
    // ou registro (D-PROD-87). Escritas dos manejos do mapa não tocam nestes
    // campos e seguem livres.
    const camposDoCadastro = Object.keys(patch).filter((campo) => CAMPOS_SO_DO_CADASTRO.has(campo));
    if (camposDoCadastro.length) {
      const motivoHistorico = await motivoDeHistoricoDoLote(tx, auth.clienteId, anterior);
      if (motivoHistorico) {
        throw loteUpdateBlocked(motivoHistorico, { details: { id, campos: camposDoCadastro } });
      }
    }

    // A origem decide se o lote é entrada no rebanho ou cabeças vindas de
    // outro lote. Trocá-la de um lado para o outro mudaria a conta histórica
    // em silêncio (500 + 50 = 550). Troca dentro da mesma classe segue livre
    // (ex.: motivo COMPRA → AJUSTE pelo cadastro).
    if (
      Object.prototype.hasOwnProperty.call(patch, 'origem') &&
      origemDerivadaDeManejo(patch.origem) !== origemDerivadaDeManejo(anterior.origem)
    ) {
      throw new AppError('REQUEST_VALIDATION_FAILED', 'origem do lote não pode trocar entre entrada e gerado por manejo', {
        details: { field: 'origem', reason: 'classe_de_origem_imutavel' },
      });
    }

    // Etapa 2: mudou a compra (forma, valor, pesos ou despesas)? confere e recalcula o total e o valor por cabeça
    // com o cadastro de agora + o que mudou (as linhas não mudam por aqui).
    // Com conta a pagar ativa, nada que a conta copiou muda por aqui.
    await exigirSemContaAPagarAtiva(tx, auth.clienteId, anterior, patch);
    if (CAMPOS_DA_COMPRA.some((k) => Object.prototype.hasOwnProperty.call(patch, k))) {
      const atual = { ...comoLotePublico(anterior), ...patch };
      Object.assign(patch, conferirCompra(atual, linhasDaEntrada(anterior)));
    }

    // B4/R2 (D-PROD-146): só um vínculo de fornecedor NOVO é validado; o atual
    // (mesmo id, mesmo que hoje inativo) e a remoção (null) seguem aceitos.
    if (patch.fornecedor_id && patch.fornecedor_id !== anterior.fornecedor_id) {
      await exigirFornecedorAssociavel(tx, auth.clienteId, String(anterior.empresa_id), String(patch.fornecedor_id));
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'setor_id')) {
      const setorId =
        patch.setor_id === undefined || patch.setor_id === null
          ? null
          : String(patch.setor_id);
      const setor = await resolverSetor(tx, auth.clienteId, setorId);
      patch.setor_id = setor.setor_id;
      patch.setor_nome = setor.setor_nome;
    }

    if (Object.prototype.hasOwnProperty.call(patch, 'area_atual_id')) {
      const areaId =
        patch.area_atual_id === undefined || patch.area_atual_id === null
          ? null
          : String(patch.area_atual_id);
      const area = await resolverArea(tx, auth.clienteId, areaId);
      patch.area_atual_id = area.id;
      patch.area_atual_nome = area.nome;
    }

    const registro = Object.keys(patch).length
      ? await atualizarLotePorId(tx, auth.clienteId, id, patch)
      : anterior;
    // Etapa 3B-1 (D-PROD-410): no modelo pasto × categoria o nome do grupo é calculado e o identificador muda só pelo
    // comando do identificador — o cadastro da entrada não reescreve posição.

    const publico = comoLotePublico(registro);
    // D-PROD-196: corpo só com chaves ignoradas (ex.: raça de um cliente
    // antigo) não muda nada — sem auditoria de uma alteração que não houve.
    if (!Object.keys(patch).length) return publico;

    await registrarEvento(
      contexto,
      {
        acao: 'update',
        entidade: 'Lote',
        entidadeId: id,
        dadosAnteriores: comoLotePublico(anterior),
        dadosNovos: publico,
      },
      tx
    );

    return publico;
  });
};

/** Compatibilidade de `details.vinculo` com o contrato de antes da MAIKE-LOTES-R1. */
const VINCULO_DO_CONTRATO_ANTERIOR = Object.freeze({
  movimentacao_ativa: 'movimentacoes_mapa',
  estado_divergente_da_entrada: 'lote_com_manejo',
});

/**
 * Lote por id, INCLUSIVE excluído logicamente: leitura administrativa e de
 * histórico (resolve identidade e retrato sem reativar). Outro tenant: 404.
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id
 */
export const buscarPorId = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const registro = await buscarLote(auth.clienteId, id);
  if (!registro) throw loteNotFound();
  return comoLotePublico(registro);
};

/**
 * Elegibilidade de exclusão — só leitura. O DELETE revalida tudo com o lote
 * travado; este resultado nunca autoriza nada sozinho.
 * @param {{auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id
 */
export const elegibilidadeExclusao = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const lote = await buscarLote(auth.clienteId, id, tx);
    if (!lote) throw loteNotFound();
    const r = await avaliarExclusaoLote(tx, auth.clienteId, lote);
    return { lote_id: id, tipo: r.tipo, motivo: r.motivo, detalhes: r.detalhes };
  });
};

/**
 * Excluir do Cadastro (MAIKE-LOTES-R1, D-PROD-100): trava o lote, reavalia e
 * decide entre exclusão FÍSICA (sem histórico), LÓGICA (histórico só
 * cancelado com prova, ou anexo a preservar) ou recusa. Repetir sobre lote já
 * excluído logicamente é idempotente: 204, sem novo efeito nem auditoria.
 * @param {{requestId: string, auth: import('../../shared/auth/authContext.js').AuthContext}} contexto @param {string} id
 * @returns {Promise<{tipo: string}>}
 */
export const excluir = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    // R2E-P1: no ledger, áreas antes do Lote (mesma ordem da transferência).
    await travarAreasDoLoteNoLedger(tx, auth.clienteId, id);
    // Trava primeiro: escritores que citam o lote tomam FOR SHARE na mesma
    // linha, então exclusão e novo vínculo nunca se cruzam (TOCTOU).
    await tx.$queryRaw`SELECT id FROM "CADANIMAIS" WHERE cliente_id = ${auth.clienteId} AND id = ${id} FOR UPDATE`;
    const anterior = await buscarLote(auth.clienteId, id, tx);
    if (!anterior) throw loteNotFound();

    const avaliacao = await avaliarExclusaoLote(tx, auth.clienteId, anterior);
    if (avaliacao.tipo === TIPO_JA_EXCLUIDO) return { tipo: TIPO_JA_EXCLUIDO };
    if (avaliacao.tipo === TIPO_BLOQUEADO && avaliacao.motivo === MOTIVO_CONTA_A_PAGAR) {
      throw new AppError('ENTRADA_COM_CONTA_A_PAGAR', 'esta entrada tem conta a pagar na Central de Lançamentos; cancele ou exclua o lançamento lá antes de excluir a entrada', {
        details: { id, motivo: avaliacao.motivo, ...avaliacao.detalhes },
      });
    }
    if (avaliacao.tipo === TIPO_BLOQUEADO) {
      // `vinculo` mantém os nomes do contrato anterior; `motivo` é o código novo, mais preciso.
      throw loteDeleteBlocked(VINCULO_DO_CONTRATO_ANTERIOR[avaliacao.motivo] ?? avaliacao.motivo, {
        details: { id, motivo: avaliacao.motivo, ...avaliacao.detalhes },
      });
    }

    // R2E-P1: no ledger a entrada é cancelada (sem fato além dela) e o cadastro vira tombstone — a posição tem FK para o lote.
    const ledger = await cancelarEntradaParaExclusao(tx, contexto, anterior);
    if (avaliacao.tipo === TIPO_LOGICA || ledger.ativo) {
      const marcado = await marcarLoteExcluido(tx, auth.clienteId, id, auth.usuarioId);
      await registrarEvento(
        contexto,
        {
          acao: 'exclusao_logica',
          entidade: 'Lote',
          entidadeId: id,
          dadosAnteriores: comoLotePublico(anterior),
          dadosNovos: { ...comoLotePublico(marcado), motivo_exclusao: avaliacao.motivo, ...avaliacao.detalhes },
        },
        tx
      );
      return { tipo: TIPO_LOGICA };
    }

    await excluirLotePorId(tx, auth.clienteId, id);
    await registrarEvento(
      contexto,
      {
        acao: 'delete',
        entidade: 'Lote',
        entidadeId: id,
        dadosAnteriores: comoLotePublico(anterior),
      },
      tx
    );
    return { tipo: TIPO_FISICA };
  });
};
