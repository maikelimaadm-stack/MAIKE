/**
 * MAK IA — o chat que LANÇA, com confirmação (D-PROD-596, muda o D-PROD-230).
 *
 * A IA nunca grava. Ela monta o lançamento e o servidor prepara um CARTÃO; quem grava é a PESSOA, tocando em
 * Confirmar, e o que grava é a ROTA REAL da tela, com o token dela (autenticação, guarda, schema, recibo,
 * auditoria e eventos da própria rota). Fluxo:
 *
 *  1. `formato_lancamento`: o corpo exato que a rota aceita (lido do schema registrado da rota, nunca copiado).
 *  2. `preparar_lancamento`: confere a permissão pelo catálogo, força a empresa do chat e um `operation_id` novo,
 *     faz o ENSAIO da rota (autenticação + schema, sem guarda nem handler, nada gravado), roda a prévia real
 *     quando a operação tem uma (abastecimento), troca cada id por nome lendo o banco NESTE tenant (id que não
 *     é da fazenda = recusa) e devolve o cartão com um vale assinado (HMAC, 15 minutos, desta pessoa).
 *  3. `POST /assistente/lancamentos/confirmar` {vale}: confere assinatura, validade, pessoa, tenant e de novo a
 *     permissão, e chama a rota real com o MESMO corpo. O `operation_id` do vale faz a confirmação idempotente:
 *     tocar duas vezes não lança duas vezes.
 *
 * Fora do catálogo não existe lançamento: módulo que se declarar no catálogo já fica lançável aqui. D-PROD-597:
 * financeiro e rebanho entraram assim; o ensaio agora roda também a guarda da rota (ela pode depender do corpo).
 */

import { createHmac, hkdfSync, randomUUID, timingSafeEqual } from 'node:crypto';

import { env } from '../../config/env.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { carregarAutorizacao } from '../../shared/auth/autorizacaoTela.js';
import { AppError } from '../../shared/errors/AppError.js';
import { CATALOGO, operacaoGrava, operacaoPermitida } from '../../catalogoSistema/catalogoSistema.js';
import { CAMPO_ID_DO_APARELHO, CAMPO_RECIBO, ESCOPO_TENANT } from '../../catalogoSistema/contratoCatalogo.js';
import { validarEntrada } from './assistenteFiltros.js';
import { formatoDaRota } from './assistenteEnsaio.js';
import { FONTES } from '../../centralEventos/centralEventos.js';
import { ACOES as ACOES_AUTOMACAO } from '../automacoes/automacaoService.js';
import { OPERACOES_CONFERIDAS, REFERENCIAS_REBANHO, conferirRebanho, pastosDoCorpo } from './assistenteRebanho.js';
import { mensagemDeRevogado, registrarResultado, reservarConfirmacao } from './assistenteCartoes.js';

/** Métodos que o chat pode usar para gravar (D-PROD-599: PATCH e DELETE entram com as automações). */
export const METODOS_DE_LANCAMENTO = Object.freeze(['POST', 'PATCH', 'DELETE']);
/** Operações que o chat pode preparar: as do catálogo que gravam, por um desses métodos. */
const LANCAVEIS = CATALOGO.operacoes.filter((op) => operacaoGrava(op) && METODOS_DE_LANCAMENTO.includes(op.rota.metodo));
export const OPERACOES_LANCAVEIS = Object.freeze(LANCAVEIS.map((op) => op.id));

/** O vale do cartão vale por este tempo. */
export const VALIDADE_VALE_MS = 15 * 60 * 1000;
/** Quantos cartões de uma mesma resposta são conferidos juntos (o ensaio tem prazo). */
export const MAX_PASSOS_ENCADEADOS = 12;
export const TAMANHO_MAXIMO_VALE = 24000;
const ID_SEGURO = /^[A-Za-z0-9_-]{1,64}$/;

export const DEFINICOES_LANCAMENTO = Object.freeze([
  {
    name: 'formato_lancamento',
    description:
      'O corpo EXATO que um lançamento aceita (campos, obrigatórios, formatos). Chame antes de preparar_lancamento. empresa_id e operation_id o sistema põe sozinho; não mande.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['operacao'],
      properties: { operacao: { type: 'string', enum: [...OPERACOES_LANCAVEIS] } },
    },
  },
  {
    name: 'preparar_lancamento',
    description:
      'Prepara um lançamento (estoque, abastecimento, financeiro, rebanho, automações, exclusão, cancelamento…) e mostra à pessoa um cartão com Confirmar. NÃO grava: só grava quando a pessoa tocar em Confirmar. Ids vêm de consultas (consultar_sistema), nunca invente. Números decimais vão como texto ("12.5"). Para operação com :id na rota (excluir, cancelar, alterar), mande id. Em resumo, uma frase curta do que vai ser lançado.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['operacao', 'corpo', 'resumo'],
      properties: {
        operacao: { type: 'string', enum: [...OPERACOES_LANCAVEIS] },
        id: { type: 'string', maxLength: 64 },
        corpo: { type: 'object' },
        resumo: { type: 'string', minLength: 1, maxLength: 200 },
      },
    },
  },
]);

export const NOMES_LANCAMENTO = Object.freeze(DEFINICOES_LANCAMENTO.map((d) => d.name));

const erro = (mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem);

// ─── vale assinado ──────────────────────────────────────────────────────────

const ROTULO = 'maike-mak-ia-lancamento:v1';
const SAL = 'maike-mak-ia';
let chaveCache = /** @type {Buffer|null} */ (null);
let segredoCache = /** @type {string|null} */ (null);
const chave = () => {
  const segredo = env.authSecret;
  if (!segredo) throw new AppError('INTERNAL_ERROR', 'segredo do servidor ausente');
  if (segredoCache !== segredo) {
    chaveCache = Buffer.from(hkdfSync('sha256', Buffer.from(segredo, 'utf8'), Buffer.from(SAL, 'utf8'), ROTULO, 32));
    segredoCache = segredo;
  }
  return /** @type {Buffer} */ (chaveCache);
};
const mac = (texto) => createHmac('sha256', chave()).update(texto).digest('base64url');

/**
 * @typedef {{ v: 1, c: string, u: string, e: string, op: string, url: string, corpo: Record<string, unknown>, n?: number, exp: number }} Vale
 */

/** @param {Omit<Vale, 'v'>} dados */
export const assinarVale = (dados) => {
  const texto = Buffer.from(JSON.stringify({ v: 1, ...dados }), 'utf8').toString('base64url');
  return `${texto}.${mac(texto)}`;
};

const valeInvalido = () => new AppError('REQUEST_VALIDATION_FAILED', 'este cartão não vale mais; peça de novo ao assistente', { details: { field: 'vale', reason: 'vale_invalido' } });

/**
 * Confere o vale. Recusa (sempre a mesma mensagem) se foi mexido, venceu ou é de outra pessoa ou tenant.
 * @param {unknown} vale @param {{ clienteId: string, usuarioId: string }} auth @param {number} [agora]
 * @returns {Vale}
 */
export const lerVale = (vale, auth, agora = Date.now()) => {
  if (typeof vale !== 'string' || vale.length > TAMANHO_MAXIMO_VALE) throw valeInvalido();
  const [texto, assinatura, ...resto] = vale.split('.');
  if (!texto || !assinatura || resto.length) throw valeInvalido();
  const esperado = Buffer.from(mac(texto));
  const recebido = Buffer.from(assinatura);
  if (esperado.length !== recebido.length || !timingSafeEqual(esperado, recebido)) throw valeInvalido();
  let dados;
  try {
    dados = JSON.parse(Buffer.from(texto, 'base64url').toString('utf8'));
  } catch {
    throw valeInvalido();
  }
  if (dados?.v !== 1 || typeof dados.exp !== 'number' || dados.exp < agora) throw valeInvalido();
  if (dados.c !== auth.clienteId || dados.u !== auth.usuarioId) throw valeInvalido();
  return dados;
};

// ─── cartão: nomes lidos do banco, no tenant ────────────────────────────────

const MOEDA = (v) => `R$ ${String(v).replace('.', ',')}`;
const NUM = (v) => String(v).replace('.', ',');
const DATA = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v)) ? String(v).slice(0, 10).split('-').reverse().join('/') : String(v));
const UNIDADE = (u) => (u === 'KG' ? 'kg' : u === 'L' ? 'L' : String(u ?? '').toLowerCase());

const TITULOS = Object.freeze({
  'estoque.entrada.confirmar': 'Entrada no estoque',
  'estoque.saida.confirmar': 'Saída do estoque',
  'estoque.ajuste.confirmar': 'Ajuste de inventário',
  'estoque.entrada.excluir': 'Excluir entrada do estoque',
  'estoque.saida.excluir': 'Excluir saída do estoque',
  'estoque.ajuste.excluir': 'Excluir ajuste de inventário',
  'abastecimento.confirmar': 'Abastecimento',
  'abastecimento.cancelar': 'Cancelar abastecimento',
  'financeiro.criar': 'Lançamento financeiro (rascunho)',
  'financeiro.confirmar': 'Confirmar lançamento financeiro',
  'financeiro.cancelar': 'Cancelar lançamento financeiro',
  'financeiro.liquidar': 'Baixa de título',
  'financeiro.estornar_liquidacao': 'Estornar baixa de título',
  'rebanho.transferencia.confirmar': 'Transferência de pasto',
  'rebanho.pesagem.confirmar': 'Pesagem',
  'rebanho.nascimento.confirmar': 'Nascimento',
  'rebanho.mudanca_categoria.confirmar': 'Mudança de categoria',
  'rebanho.morte.confirmar': 'Morte',
  'rebanho.abate.confirmar': 'Abate',
  'automacoes.criar': 'Nova automação',
  'automacoes.alterar': 'Alterar automação',
  'automacoes.excluir': 'Excluir automação',
  'cadastros.produto.criar': 'Novo produto',
  'cadastros.parceiro.criar': 'Nova pessoa ou empresa',
  'cadastros.local_estoque.criar': 'Novo depósito',
  'cadastros.pasto.criar': 'Novo pasto',
  'cadastros.setor.criar': 'Novo setor',
  'cadastros.lote.criar': 'Entrada de animais',
  'cadastros.bem.criar': 'Nova máquina ou bem',
  'cadastros.marca.criar': 'Nova marca',
  'cadastros.categoria.criar': 'Nova categoria de produto',
  'cadastros.leitura_cocho.confirmar': 'Leitura de cocho',
  'cadastros.atividade.confirmar': 'Atividade no pasto',
});
const PAPEL = Object.freeze({ prestador_servico: 'prestador de serviço', funcionario: 'funcionário' });

/** Tipos de operação que pedem o cartão de alerta (desfazem algo já gravado). */
const TIPOS_PERIGOSOS = Object.freeze(['exclusao', 'cancelamento']);
const GATILHO = (v) => (v === 'evento' ? 'a cada fato novo' : v === 'agenda' ? 'uma vez por dia' : String(v));
const DIRECAO = (v) => (v === 'PAGAR' ? 'A pagar' : v === 'RECEBER' ? 'A receber' : String(v));

/** Campos simples mostrados no cartão, na ordem. @type {ReadonlyArray<[string, string, (v: any) => string]>} */
const CAMPOS = Object.freeze([
  ['data_entrada', 'Data', DATA], ['data_saida', 'Data', DATA], ['data_operacional', 'Data', DATA],
  ['documento_numero', 'Documento', String], ['quantidade', 'Quantidade', NUM], ['medidor_leitura', 'Medidor', NUM],
  ['tanque_cheio', 'Tanque cheio', (v) => (v ? 'sim' : 'não')], ['custo_total', 'Custo total', MOEDA],
  ['motivo', 'Motivo', String], ['observacao', 'Observação', String],
  // D-PROD-597: financeiro e rebanho.
  ['direcao', 'Tipo', DIRECAO], ['data_emissao', 'Emissão', DATA], ['data_movimentacao', 'Data', DATA], ['data', 'Data', DATA],
  ['descricao', 'Descrição', String], ['documento_referencia', 'Documento', String], ['valor_bruto', 'Valor', MOEDA],
  ['valor', 'Valor', MOEDA], ['metodo', 'Forma de pagamento', String], ['metodo_preferido', 'Forma de pagamento', String],
  ['observacoes', 'Observações', String], ['referencia', 'Referência', String],
  // D-PROD-599: automações.
  ['nome', 'Nome', String], ['ativo', 'Ligada', (v) => (v ? 'sim' : 'não')], ['gatilho', 'Quando roda', GATILHO],
  ['agenda_hora', 'Hora', (v) => `${String(v).padStart(2, '0')}h, no fuso da fazenda`],
  ['eventos', 'Fatos que olha', (v) => (Array.isArray(v) ? v.map((t) => FONTES.find((f) => f.tipo === t)?.descricao ?? t).join(', ') : String(v))],
  ['acao', 'O que faz', (v) => ACOES_AUTOMACAO[v]?.descricao ?? String(v)],
  // D-PROD-600: cadastros e atividades do campo.
  ['nome_produto', 'Produto', String], ['codigo_interno', 'Código', String], ['unidade_medida', 'Unidade', String],
  ['unidade_principal_estoque', 'Unidade do estoque', String], ['categoria', 'Categoria', String], ['marca', 'Marca', String],
  ['tipo_pessoa', 'Pessoa', String],
  ['razao_social', 'Razão social', String], ['cpf', 'CPF', String], ['cnpj', 'CNPJ', String], ['telefone', 'Telefone', String],
  ['email', 'E-mail', String], ['cidade', 'Cidade', String], ['estado', 'UF', String],
  ['papeis', 'Papéis', (v) => (Array.isArray(v) ? v.map((x) => PAPEL[x] ?? x).join(', ') : String(v))],
  ['funcionario_cargo', 'Cargo', String], ['tamanho_hectares', 'Tamanho', (v) => `${NUM(v)} ha`], ['tipo', 'Tipo', String],
  ['natureza', 'Natureza', String], ['modelo', 'Modelo', String], ['placa', 'Placa', String], ['codigo_frota', 'Frota', String],
  ['capacidade', 'Capacidade', String], ['data_leitura', 'Data', DATA], ['escore', 'Nota do cocho', String],
]);

/**
 * Onde cada campo de id é lido, SÓ neste tenant (e nesta empresa, onde a tabela tem empresa). D-PROD-597: vale
 * para qualquer campo com esse nome em qualquer nível do corpo (itens, linhas, rateios…), e um teste garante que
 * todo `*_id` dos lançamentos tem leitor aqui.
 * @type {Record<string, { tipo: string, buscar: (p: any, c: string, e: string, lista: string[], opId: string) => Promise<any[]>, rotulo: (r: any) => string }>}
 */
const LEITORES = {
  produto_id: { tipo: 'produto', buscar: (p, c, e, l) => p.produto.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, nome_produto: true } }), rotulo: (r) => r.nome_produto },
  local_estoque_id: { tipo: 'depósito', buscar: (p, c, _e, l) => p.localEstoque.findMany({ where: { cliente_id: c, id: { in: l } }, select: { id: true, nome: true } }), rotulo: (r) => r.nome },
  fornecedor_id: { tipo: 'fornecedor', buscar: (p, c, e, l) => p.fornecedor.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, nome: true } }), rotulo: (r) => r.nome },
  parceiro_id: { tipo: 'parceiro', buscar: (p, c, e, l) => p.fornecedor.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, nome: true } }), rotulo: (r) => r.nome },
  bem_id: { tipo: 'máquina ou veículo', buscar: (p, c, e, l) => p.bemPatrimonial.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, nome: true, codigo_frota: true } }), rotulo: (r) => (r.codigo_frota ? `${r.nome} (${r.codigo_frota})` : r.nome) },
  tanque_id: { tipo: 'tanque', buscar: (p, c, _e, l) => p.tanqueBem.findMany({ where: { cliente_id: c, id: { in: l } }, select: { id: true, identificador: true } }), rotulo: (r) => r.identificador },
  motivo_id: {
    tipo: 'motivo',
    buscar: (p, c, _e, l, opId) => (opId.startsWith('estoque.saida.') ? p.motivoSaidaEstoque : p.motivoEntradaEstoque).findMany({ where: { cliente_id: c, id: { in: l } }, select: { id: true, nome: true } }),
    rotulo: (r) => r.nome,
  },
  natureza_id: { tipo: 'natureza financeira', buscar: (p, c, e, l) => p.naturezaFinanceira.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, numero: true, nome: true } }), rotulo: (r) => `${r.numero} ${r.nome}` },
  centro_custo_id: { tipo: 'centro de custo', buscar: (p, c, e, l) => p.centroCusto.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, numero: true, nome: true } }), rotulo: (r) => `${r.numero} ${r.nome}` },
  centro_resultado_id: { tipo: 'centro de resultado', buscar: (p, c, e, l) => p.centroResultado.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, numero: true, nome: true } }), rotulo: (r) => `${r.numero} ${r.nome}` },
  area_id: { tipo: 'pasto', buscar: (p, c, e, l) => p.areaPastagem.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, nome: true } }), rotulo: (r) => r.nome },
  posicao_id: { tipo: 'grupo de animais', buscar: (p, c, e, l) => p.posicaoRebanho.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, nome: true } }), rotulo: (r) => r.nome },
  duplicado_de_id: { tipo: 'lançamento financeiro de origem', buscar: (p, c, e, l) => p.operacaoFinanceira.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, numero: true } }), rotulo: (r) => `nº ${r.numero}` },
  estoque_lote_nota_id: {
    tipo: 'lote do estoque',
    buscar: (p, c, e, l) => p.estoqueLoteNota.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, numero_documento: true, lote_fabricante: true, data_documento: true } }),
    rotulo: (r) => [r.lote_fabricante ? `lote ${r.lote_fabricante}` : null, r.numero_documento ? `nota ${r.numero_documento}` : null, r.data_documento ? DATA(r.data_documento.toISOString()) : null].filter(Boolean).join(' · ') || 'lote do estoque',
  },
  categoria_manejo_id: { tipo: 'categoria', buscar: (p, c, e, l) => p.categoriaManejo.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, nome: true } }), rotulo: (r) => r.nome },
  // D-PROD-600: cadastros e atividades do campo.
  setor_id: { tipo: 'setor', buscar: (p, c, e, l) => p.setor.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, nome: true } }), rotulo: (r) => r.nome },
  cultura_id: { tipo: 'cultura', buscar: (p, c, e, l) => p.cultura.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, nome: true } }), rotulo: (r) => r.nome },
  lote_operacional_id: { tipo: 'lote', buscar: (p, c, e, l) => p.loteOperacional.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, nome: true } }), rotulo: (r) => r.nome },
  familia_id: { tipo: 'família de bem', buscar: (p, c, _e, l) => p.familiaPatrimonial.findMany({ where: { cliente_id: c, id: { in: l } }, select: { id: true, nome: true } }), rotulo: (r) => r.nome },
  // `tipo_id` só existe no cadastro de bem; em outra operação não há leitor (= recusa).
  tipo_id: {
    tipo: 'tipo de bem',
    buscar: async (p, c, _e, l, opId) => (opId === 'cadastros.bem.criar' ? p.tipoPatrimonial.findMany({ where: { cliente_id: c, id: { in: l } }, select: { id: true, nome: true } }) : []),
    rotulo: (r) => r.nome,
  },
  responsavel_usuario_id: { tipo: 'usuário', buscar: (p, c, _e, l) => p.usuario.findMany({ where: { cliente_id: c, id: { in: l } }, select: { id: true, nome: true } }), rotulo: (r) => r.nome },
  categoria_pai_id: { tipo: 'categoria de produto', buscar: (p, c, _e, l) => p.categoria.findMany({ where: { cliente_id: c, id: { in: l } }, select: { id: true, nome: true } }), rotulo: (r) => r.nome },
  ponto_suplementacao_id: { tipo: 'ponto de suplementação', buscar: (p, c, e, l) => p.pontoSuplementacao.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, nome_ponto: true } }), rotulo: (r) => r.nome_ponto },
  tipo_atividade_id: { tipo: 'tipo de atividade', buscar: (p, c, _e, l) => p.tipoAtividade.findMany({ where: { cliente_id: c, id: { in: l } }, select: { id: true, nome: true } }), rotulo: (r) => r.nome },
};
/** Campos com outro nome que são lidos pelo mesmo leitor. */
const SINONIMOS = Object.freeze({
  area_destino_id: 'area_id', area_origem_id: 'area_id', area_ids: 'area_id', lote_id: 'posicao_id', lotes_selecionados: 'posicao_id',
  categoria_manejo_id_atual: 'categoria_manejo_id', categoria_manejo_id_novo: 'categoria_manejo_id',
  area_atual_id: 'area_id', implemento_bem_id: 'bem_id', produto_ids: 'produto_id',
  proprietario_parceiro_id: 'parceiro_id', fornecedor_parceiro_id: 'parceiro_id',
  // D-PROD-608: o operador é um funcionário (cadastro de parceiros) e o serviço da máquina é um tipo de atividade.
  operador_id: 'fornecedor_id', servico_tipo_id: 'tipo_atividade_id',
});
/** @param {string} campo */
export const leitorDoCampo = (campo) => {
  const nome = Object.prototype.hasOwnProperty.call(SINONIMOS, campo) ? SINONIMOS[/** @type {keyof typeof SINONIMOS} */ (campo)] : campo;
  return Object.prototype.hasOwnProperty.call(LEITORES, nome) ? nome : null;
};

/**
 * O registro do `:id` da rota (o lançamento, o título, a baixa), lido neste tenant e nesta empresa. Id de outro
 * lugar = recusa; operação sem leitor aqui fica com a rota real (que confere o tenant de qualquer jeito).
 * @type {Record<string, { tipo: string, buscar: (p: any, c: string, e: string, id: string) => Promise<any>, rotulo: (r: any) => string }>}
 */
const REGISTRO_DA_ROTA = {
  '/operacoes-financeiras/:id': { tipo: 'lançamento financeiro', buscar: (p, c, e, id) => p.operacaoFinanceira.findFirst({ where: { cliente_id: c, empresa_id: e, id }, select: { numero: true } }), rotulo: (r) => `nº ${r.numero}` },
  '/titulos-financeiros/:id': { tipo: 'título', buscar: (p, c, e, id) => p.tituloFinanceiro.findFirst({ where: { cliente_id: c, empresa_id: e, id }, select: { vencimento: true, valor: true } }), rotulo: (r) => `${MOEDA(String(r.valor))} · vence ${DATA(r.vencimento.toISOString())}` },
  '/automacoes/:id': { tipo: 'automação', buscar: (p, c, e, id) => p.automacao.findFirst({ where: { cliente_id: c, empresa_id: e, id }, select: { nome: true, ativo: true } }), rotulo: (r) => `${r.nome}${r.ativo ? '' : ' (desligada)'}` },
  '/liquidacoes-financeiras/:id': { tipo: 'baixa', buscar: (p, c, e, id) => p.liquidacaoFinanceira.findFirst({ where: { cliente_id: c, empresa_id: e, id }, select: { valor: true, data: true } }), rotulo: (r) => `${MOEDA(String(r.valor))} em ${DATA(r.data.toISOString())}` },
};
const ROTULO_REGISTRO = Object.freeze({ '/automacoes/:id': 'Automação', '/operacoes-financeiras/:id': 'Lançamento', '/titulos-financeiros/:id': 'Título', '/liquidacoes-financeiras/:id': 'Baixa' });

/** Junta, por leitor, os ids citados em qualquer nível do corpo. @param {any} corpo */
export const idsDoCorpo = (corpo) => {
  /** @type {Record<string, Set<string>>} */
  const ids = {};
  const visitar = (v, profundidade) => {
    if (profundidade > 4 || !v || typeof v !== 'object') return;
    if (Array.isArray(v)) {
      v.slice(0, 200).forEach((x) => visitar(x, profundidade + 1));
      return;
    }
    for (const [campo, valor] of Object.entries(v)) {
      const leitor = leitorDoCampo(campo);
      if (leitor) {
        const lista = Array.isArray(valor) ? valor : [valor];
        for (const x of lista) if (typeof x === 'string' && x) (ids[leitor] ??= new Set()).add(x);
      } else visitar(valor, profundidade + 1);
    }
  };
  visitar(corpo, 0);
  return ids;
};

/**
 * Lê os nomes de tudo que o corpo cita, SÓ deste tenant (e desta empresa, onde a tabela tem empresa).
 * Id citado que não é da fazenda = recusa: a IA não pode lançar em cadastro de outro lugar nem inventado.
 * @param {string} clienteId @param {string} empresaId @param {string} opId @param {any} corpo
 */
const lerNomes = async (clienteId, empresaId, opId, corpo) => {
  const p = getPrismaClient();
  /** @type {Record<string, Map<string, string>>} */
  const nomes = {};
  await Promise.all(Object.entries(idsDoCorpo(corpo)).map(async ([campo, conjunto]) => {
    const leitor = LEITORES[campo];
    const lista = [...conjunto];
    nomes[campo] = new Map();
    const achados = await leitor.buscar(p, clienteId, empresaId, lista, opId);
    for (const r of achados) nomes[campo].set(r.id, leitor.rotulo(r));
    const faltou = lista.find((id) => !nomes[campo].has(id));
    if (faltou) throw erro(`não achei ${leitor.tipo} com o id ${faltou} nesta fazenda; consulte antes e use o id que a consulta devolver`);
  }));
  // Os campos com sinônimo leem do mesmo mapa.
  for (const [campo, base] of Object.entries(SINONIMOS)) if (nomes[base]) nomes[campo] = nomes[base];
  return nomes;
};

/**
 * A linha do registro do `:id` (ou nada, se a rota não tem leitor). Id de fora do tenant = recusa.
 * @param {string} clienteId @param {string} empresaId @param {string} molde url da operação @param {unknown} id
 */
const lerRegistroDaRota = async (clienteId, empresaId, molde, id) => {
  const base = Object.keys(REGISTRO_DA_ROTA).find((u) => molde.startsWith(u));
  if (!base || typeof id !== 'string') return null;
  const leitor = REGISTRO_DA_ROTA[base];
  const r = await leitor.buscar(getPrismaClient(), clienteId, empresaId, id);
  if (!r) throw erro(`não achei ${leitor.tipo} com o id ${id} nesta fazenda; consulte antes e use o id que a consulta devolver`);
  return { rotulo: ROTULO_REGISTRO[/** @type {keyof typeof ROTULO_REGISTRO} */ (base)], valor: leitor.rotulo(r) };
};

/**
 * As linhas do cartão: o que vai ser gravado, com nomes, nunca ids. Pura (recebe os nomes já lidos).
 * @param {any} corpo @param {Record<string, Map<string, string>>} nomes @param {any} [previa]
 */
export const linhasDoCartao = (corpo, nomes, previa = null) => {
  const nome = (campo, id) => nomes[campo]?.get(id) ?? id;
  /** @type {Array<{ rotulo: string, valor: string }>} */
  const linhas = [];
  const add = (rotulo, valor) => {
    if (valor !== undefined && valor !== null && String(valor).trim() !== '') linhas.push({ rotulo, valor: String(valor) });
  };
  add('Máquina', corpo.bem_id && nome('bem_id', corpo.bem_id));
  add('Tanque', corpo.tanque_id && nome('tanque_id', corpo.tanque_id));
  add('Produto', corpo.produto_id && nome('produto_id', corpo.produto_id));
  add('Depósito', corpo.local_estoque_id && nome('local_estoque_id', corpo.local_estoque_id));
  add('Motivo', corpo.motivo_id && nome('motivo_id', corpo.motivo_id));
  add('Fornecedor', corpo.fornecedor_id && nome('fornecedor_id', corpo.fornecedor_id));
  add('Parceiro', corpo.parceiro_id && nome('parceiro_id', corpo.parceiro_id));
  add('Pasto', corpo.area_id && nome('area_id', corpo.area_id));
  add('Pasto de origem', corpo.area_origem_id && nome('area_origem_id', corpo.area_origem_id));
  add('Pasto de destino', corpo.area_destino_id && nome('area_destino_id', corpo.area_destino_id));
  if (Array.isArray(corpo.area_ids)) add('Pastos', corpo.area_ids.map((id) => nome('area_ids', id)).join(', '));
  if (Array.isArray(corpo.lotes_selecionados)) add('Grupos', corpo.lotes_selecionados.map((id) => nome('lotes_selecionados', id)).join(', '));
  add('Setor', corpo.setor_id && nome('setor_id', corpo.setor_id));
  add('Pasto atual', corpo.area_atual_id && nome('area_atual_id', corpo.area_atual_id));
  add('Lote', corpo.lote_operacional_id && nome('lote_operacional_id', corpo.lote_operacional_id));
  add('Tipo de bem', corpo.tipo_id && nome('tipo_id', corpo.tipo_id));
  add('Dentro da categoria', corpo.categoria_pai_id && nome('categoria_pai_id', corpo.categoria_pai_id));
  add('Ponto de suplementação', corpo.ponto_suplementacao_id && nome('ponto_suplementacao_id', corpo.ponto_suplementacao_id));
  add('Atividade', corpo.tipo_atividade_id && nome('tipo_atividade_id', corpo.tipo_atividade_id));
  add('Centro de custo', corpo.centro_custo_id && nome('centro_custo_id', corpo.centro_custo_id));
  for (const [campo, rotulo, formatar] of CAMPOS) if (corpo[campo] !== undefined && corpo[campo] !== null) add(rotulo, formatar(corpo[campo]));
  const itens = Array.isArray(corpo.itens) ? corpo.itens : [];
  itens.forEach((i, n) => {
    const qtd = i?.quantidade ?? i?.quantidade_contada;
    const partes = [
      i?.produto_id ? nome('produto_id', i.produto_id) : null,
      i?.posicao_id ? nome('posicao_id', i.posicao_id) : null,
      corpo.area_destino_id && !i?.posicao_id && i?.categoria ? i.categoria : null,
      i?.descricao ?? null,
      qtd !== undefined ? `${NUM(qtd)} ${i?.posicao_id || (corpo.area_destino_id && i?.categoria) ? 'cab.' : UNIDADE(i?.unidade)}${i?.quantidade_contada !== undefined ? ' contados' : ''}`.trim() : null,
      i?.local_estoque_id ? `no ${nome('local_estoque_id', i.local_estoque_id)}` : null,
      i?.custo_unitario !== undefined ? `a ${MOEDA(i.custo_unitario)}` : null,
      i?.valor_unitario !== undefined ? `a ${MOEDA(i.valor_unitario)}` : null,
    ].filter(Boolean);
    add(itens.length > 1 ? `Item ${n + 1}` : 'Item', partes.join(' · '));
  });
  // D-PROD-601: transferência de vários grupos vira UM lançamento no histórico do pasto (o título mostra só o 1º grupo).
  const gruposMovidos = itens.filter((i) => i?.posicao_id || i?.categoria).length;
  if (corpo.area_destino_id && gruposMovidos > 1) {
    add('Atenção', `Fica um lançamento só com os ${gruposMovidos} grupos. Para desfazer, exclua só este; ele devolve todos.`);
  }
  // Rebanho: cada linha do manejo ou da baixa.
  const linhasRebanho = Array.isArray(corpo.linhas) ? corpo.linhas : [];
  linhasRebanho.forEach((l, n) => {
    const partes = [
      l?.lote_id ? nome('lote_id', l.lote_id) : null,
      l?.categoria ?? l?.categoria_atual ?? null,
      l?.categoria_nova ? `→ ${l.categoria_nova}` : null,
      l?.sexo ?? null,
      l?.quantidade !== undefined ? `${NUM(l.quantidade)} cab.` : null,
      l?.cabecas !== undefined ? `${NUM(l.cabecas)} cab.` : null,
      l?.peso_medio_kg !== undefined ? `${NUM(l.peso_medio_kg)} kg` : null,
      l?.causa_morte ?? null,
      l?.destino_nome ?? null,
    ].filter(Boolean);
    add(linhasRebanho.length > 1 ? `Linha ${n + 1}` : 'Linha', partes.join(' · '));
  });
  // Atividade no pasto: produtos, máquinas e mão de obra, resumidos.
  const gastos = Array.isArray(corpo.produtos) ? corpo.produtos : [];
  gastos.forEach((g, n) => add(gastos.length > 1 ? `Produto ${n + 1}` : 'Produto usado', [g?.produto_id ? nome('produto_id', g.produto_id) : null, g?.quantidade !== undefined ? `${NUM(g.quantidade)} ${UNIDADE(g?.unidade)}`.trim() : null, g?.local_estoque_id ? `do ${nome('local_estoque_id', g.local_estoque_id)}` : null].filter(Boolean).join(' · ')));
  const maquinas = Array.isArray(corpo.maquinas) ? corpo.maquinas : [];
  if (maquinas.length) add('Máquinas', maquinas.map((m) => [m?.bem_id ? nome('bem_id', m.bem_id) : null, m?.implemento_bem_id ? `com ${nome('implemento_bem_id', m.implemento_bem_id)}` : null].filter(Boolean).join(' ')).join(', '));
  const mao = Array.isArray(corpo.mao_de_obra) ? corpo.mao_de_obra : [];
  if (mao.length) add('Mão de obra', mao.map((m) => [m?.parceiro_id ? nome('parceiro_id', m.parceiro_id) : null, m?.quantidade !== undefined ? `${NUM(m.quantidade)} ${String(m?.unidade ?? '').toLowerCase()}`.trim() : null].filter(Boolean).join(' · ')).join(', '));
  // Financeiro: rateio e parcelas, resumidos.
  const rateios = Array.isArray(corpo.rateios) ? corpo.rateios : [];
  rateios.forEach((r, n) => {
    const partes = [
      r?.natureza_id ? nome('natureza_id', r.natureza_id) : null,
      r?.centro_custo_id ? nome('centro_custo_id', r.centro_custo_id) : null,
      r?.centro_resultado_id ? nome('centro_resultado_id', r.centro_resultado_id) : null,
      r?.valor !== undefined ? MOEDA(r.valor) : null,
      r?.percentual !== undefined ? `${NUM(r.percentual)}%` : null,
    ].filter(Boolean);
    add(rateios.length > 1 ? `Rateio ${n + 1}` : 'Rateio', partes.join(' · '));
  });
  const parcelas = Array.isArray(corpo.parcelas) ? corpo.parcelas : [];
  if (parcelas.length) add(parcelas.length > 1 ? `${parcelas.length} parcelas` : 'Parcela', parcelas.slice(0, 6).map((pa) => `${DATA(pa?.vencimento)} ${MOEDA(pa?.valor)}`).join(' · ') + (parcelas.length > 6 ? ' …' : ''));
  const plano = previa?.plano;
  if (plano?.estoque?.saldo_local) add('Saldo no depósito', `${NUM(plano.estoque.saldo_local)} ${UNIDADE(plano.estoque.unidade)}`);
  if (plano?.custo_total) add('Custo estimado', MOEDA(plano.custo_total));
  // Prévia do financeiro (a confirmação só manda { versao }): o valor, as parcelas e o que mexe no estoque.
  if (plano?.valor_total !== undefined && plano?.valor_total !== null) add('Valor total', MOEDA(plano.valor_total));
  const parcelasPrevia = !parcelas.length && Array.isArray(plano?.parcelas) ? plano.parcelas : [];
  if (parcelasPrevia.length) add(parcelasPrevia.length > 1 ? `${parcelasPrevia.length} parcelas` : 'Parcela', parcelasPrevia.slice(0, 6).map((pa) => `${DATA(pa?.vencimento)} ${MOEDA(pa?.valor)}`).join(' · ') + (parcelasPrevia.length > 6 ? ' …' : ''));
  const efeito = (e) => [e?.produto_nome ?? (e?.produto_id ? nome('produto_id', e.produto_id) : null), e?.kg !== undefined && e?.kg !== null ? `${NUM(e.kg)} kg` : null, e?.local_nome ? `no ${e.local_nome}` : null].filter(Boolean).join(' · ');
  const entradas = Array.isArray(plano?.efeitos_estoque?.entradas) ? plano.efeitos_estoque.entradas : [];
  const saidas = Array.isArray(plano?.efeitos_estoque?.saidas) ? plano.efeitos_estoque.saidas : [];
  entradas.forEach((e, n) => add(entradas.length > 1 ? `Entra no estoque ${n + 1}` : 'Entra no estoque', efeito(e)));
  saidas.forEach((e, n) => add(saidas.length > 1 ? `Sai do estoque ${n + 1}` : 'Sai do estoque', efeito(e)));
  return linhas.slice(0, 20);
};

// ─── ferramentas ────────────────────────────────────────────────────────────

/** Tira do formato o que o sistema põe sozinho. @param {any} schema @param {string[]} [fixos] campos do `corpo_fixo` */
/** Campos que a rota ainda aceita só vazios (o vínculo do abastecimento com a atividade saiu, D-PROD-383): o chat não vê nem manda. */
// D-PROD-671: o vínculo com uma entrada/saída do Estoque não vem pelo chat (sem leitor de documento do Estoque no tenant); pelo chat a confirmação gera o estoque como antes.
export const CAMPOS_FORA_DO_CHAT = Object.freeze(['apontamento_id', 'vinculo_estoque_id']);

const semAutomaticos = (schema, fixos = []) => {
  if (!schema || typeof schema !== 'object') return schema ?? null;
  const fora = new Set(['empresa_id', 'operation_id', ...CAMPOS_FORA_DO_CHAT, ...fixos]);
  const props = Object.fromEntries(Object.entries(schema.properties ?? {}).filter(([c]) => !fora.has(c)));
  return { ...schema, properties: props, required: (schema.required ?? []).filter((c) => !fora.has(c)) };
};

/** Onde a operação leva o recibo: `operation_id`, ou o id do cadastro novo (gerado aqui, D-PROD-600). @param {any} op */
const campoDoRecibo = (op) => (op?.recibo?.campo === CAMPO_ID_DO_APARELHO ? CAMPO_ID_DO_APARELHO : CAMPO_RECIBO);
/** @param {any} op */
/**
 * D-PROD-628: a operação lógica de um vale (o recibo que a rota usa para não gravar duas vezes) e a operação do
 * catálogo. Vale de operação desconhecida ou sem recibo: `null`. Pura (não confere assinatura).
 * @param {{ op?: string, corpo?: Record<string, unknown> } | null | undefined} vale
 * @returns {{ opId: string, operacao: string } | null}
 */
export const reciboDoVale = (vale) => {
  const op = LANCAVEIS.find((o) => o.id === vale?.op);
  const recibo = op ? vale?.corpo?.[campoDoRecibo(op)] : undefined;
  return op && typeof recibo === 'string' && recibo ? { opId: recibo, operacao: op.id } : null;
};

const novoRecibo = (op) => (campoDoRecibo(op) === CAMPO_ID_DO_APARELHO ? { [CAMPO_ID_DO_APARELHO]: randomUUID() } : { [CAMPO_RECIBO]: `mak-ia-${randomUUID()}` });

/** @param {string} url @param {unknown} id */
const urlComId = (url, id) => {
  if (!url.includes(':id')) return url;
  if (typeof id !== 'string' || !ID_SEGURO.test(id)) throw erro('esta operação precisa do id do registro (de uma consulta)');
  return url.replace(':id', id);
};

/** @param {any} r */
const corpoDe = (r) => {
  try {
    return JSON.parse(r.body);
  } catch {
    return null;
  }
};

/**
 * @typedef {(metodo: 'POST'|'PATCH'|'DELETE', url: string, corpo: Record<string, unknown>, opcoes?: { ensaio?: boolean }) => Promise<{ statusCode: number, body: string }>} EscreverRota
 */
/**
 * D-PROD-607: roda os passos na rota real, em ordem, numa transação que volta atrás (nada fica gravado). Cada passo
 * acerta o seu corpo DENTRO da transação. Para no primeiro que falha: `recusa` = a conferência recusou (texto),
 * `statusCode` ≥ 400 = a rota recusou. Lança se o próprio ensaio falhar (banco, prazo).
 * @typedef {(passos: Array<{ metodo: string, url: string, corpo: () => Promise<any> }>) => Promise<Array<{ statusCode?: number, body?: string, corpo?: any, recusa?: string }>>} EnsaiarRotas
 */

/**
 * @param {any} contexto
 * @param {string} empresaId empresa JÁ conferida no tenant (criarExecutor)
 * @param {EscreverRota | null | undefined} escreverRota
 * @param {EnsaiarRotas | null} [ensaiarRotas]
 */
export const criarExecutorLancamentos = (contexto, empresaId, escreverRota, ensaiarRotas = null) => {
  /** Cartões já preparados nesta resposta, na ordem (D-PROD-607: o seguinte é conferido depois deles). @type {Array<{ metodo: string, url: string, opId: string, pedido: any, titulo: string }>} */
  const pendentes = [];
  /** @type {Promise<any> | null} */
  let autorizacao = null;
  const aut = () => (autorizacao ??= carregarAutorizacao(contexto));
  const schemas = new Map(DEFINICOES_LANCAMENTO.map((d) => [d.name, d.input_schema]));

  const operacaoDaPessoa = async (id) => {
    const op = LANCAVEIS.find((o) => o.id === id);
    if (!op) throw erro(`operação desconhecida: ${id}`);
    if (!operacaoPermitida(await aut(), op)) throw erro('você não tem permissão para este lançamento; quem tem essa permissão pode lançar');
    return op;
  };

  const ferramentas = {
    formato_lancamento: async (/** @type {any} */ e) => {
      const op = await operacaoDaPessoa(e.operacao);
      const f = formatoDaRota(op.rota.metodo, op.rota.url);
      return {
        operacao: op.id,
        descricao: op.descricao,
        precisa_de_id: op.rota.url.includes(':id'),
        corpo: semAutomaticos(f?.body, [...Object.keys(op.corpo_fixo ?? {}), op.recibo?.campo ?? CAMPO_RECIBO]),
        ...(REFERENCIAS_REBANHO[/** @type {keyof typeof REFERENCIAS_REBANHO} */ (op.id)] ? { tambem_aceita: REFERENCIAS_REBANHO[/** @type {keyof typeof REFERENCIAS_REBANHO} */ (op.id)] } : {}),
        observacao: 'Siga o tipo de cada campo: onde o formato pede texto, decimais vão como texto ("12.5"); onde pede número, número. Datas como "AAAA-MM-DD". Ids de consultas. O sistema põe empresa_id, operation_id, o id do cadastro novo e os campos fixos da operação.',
      };
    },
    preparar_lancamento: async (/** @type {any} */ e) => {
      const op = await operacaoDaPessoa(e.operacao);
      if (!escreverRota) throw erro('lançamento indisponível agora');
      if (!e.corpo || typeof e.corpo !== 'object' || Array.isArray(e.corpo)) throw erro('corpo tem de ser um objeto');
      const url = urlComId(op.rota.url, e.id);
      // A empresa é sempre a do chat; o recibo é sempre novo; os campos fixos da operação (o `tipo` do manejo)
      // são os do catálogo. O que a IA mandar nesses campos é trocado.
      const pedido = { ...e.corpo, ...(op.corpo_fixo ?? {}), ...(op.escopo === ESCOPO_TENANT ? {} : { empresa_id: empresaId }), ...novoRecibo(op) };
      if (op.escopo === ESCOPO_TENANT) delete pedido.empresa_id;
      if (campoDoRecibo(op) !== CAMPO_RECIBO) delete pedido[CAMPO_RECIBO];
      for (const c of CAMPOS_FORA_DO_CHAT) delete pedido[c];
      const titulo = TITULOS[op.id] ?? op.descricao;
      // Ids que a IA citou têm de ser deste tenant (e o cartão mostra os nomes) ANTES de rodar qualquer rota.
      const nomes = await lerNomes(contexto.auth.clienteId, empresaId, op.id, pedido);

      // D-PROD-607: o cartão só aparece se a rota REAL passa. Ensaio desfeito: os cartões já preparados nesta
      // resposta (na ordem) e este rodam na rota de verdade, numa transação que volta atrás; o rebanho é acertado
      // pela regra do servidor dentro dela (o grupo que um cartão anterior cria já aparece para o seguinte).
      const prisma = getPrismaClient();
      /** O que acontece no destino deste cartão (grupo que se junta a outro), visto depois dos passos anteriores. @type {string[]} */
      let avisos = [];
      const ajustar = (/** @type {any} */ p) => () => {
        const meus = p.pedido === pedido ? (avisos = []) : undefined;
        return conferirRebanho(prisma, contexto.auth.clienteId, empresaId, p.opId, p.pedido, meus);
      };
      const cadeia = [...pendentes.slice(-(MAX_PASSOS_ENCADEADOS - 1)), { metodo: op.rota.metodo, url, opId: op.id, pedido, titulo }];
      /** @type {any} */
      let corpo = null;
      if (ensaiarRotas) {
        /** @type {any[] | null} */
        let res = null;
        try {
          res = await ensaiarRotas(cadeia.map((p) => ({ metodo: p.metodo, url: p.url, corpo: ajustar(p) })));
        } catch {
          res = null; // falha do próprio ensaio (banco, prazo): segue pela conferência leve
        }
        const ultimo = res?.length ? res[res.length - 1] : null;
        const i = res ? res.length - 1 : -1;
        const anterior = i < cadeia.length - 1 && i >= 0 ? `o passo ${i + 1} (${cadeia[i].titulo}) não passa mais; refaça-o: ` : '';
        if (ultimo?.recusa) throw erro(`${anterior}${ultimo.recusa}`);
        if (ultimo && ultimo.statusCode >= 400 && ultimo.statusCode < 500) {
          const c = corpoDe(ultimo);
          throw erro(`${anterior}o lançamento não passou na conferência: ${c?.message ?? `recusado (${ultimo.statusCode}); veja o formato_lancamento`}`);
        }
        if (ultimo && i === cadeia.length - 1 && ultimo.statusCode < 400) corpo = ultimo.corpo;
      }
      if (!corpo) {
        corpo = await ajustar(cadeia[cadeia.length - 1])();
        const ensaio = await escreverRota(op.rota.metodo, url, corpo, { ensaio: true });
        if (ensaio.statusCode !== 200) {
          const c = corpoDe(ensaio);
          throw erro(c?.message ? `o lançamento não passou na conferência: ${c.message}` : `o lançamento não passou na conferência (${ensaio.statusCode}); veja o formato_lancamento`);
        }
      }

      let previa = null;
      if (op.previa) {
        const opPrevia = /** @type {any} */ (CATALOGO.operacoes.find((o) => o.id === op.previa));
        // A prévia recebe só os campos que o schema dela aceita (a do financeiro só quer a empresa).
        const aceitos = formatoDaRota(opPrevia.rota.metodo, opPrevia.rota.url)?.body?.properties;
        const semRecibo = Object.fromEntries(Object.entries(corpo).filter(([c]) => c !== campoDoRecibo(op) && (!aceitos || Object.hasOwn(aceitos, c))));
        const r = await escreverRota(opPrevia.rota.metodo, urlComId(opPrevia.rota.url, e.id), semRecibo);
        previa = corpoDe(r);
        if (r.statusCode >= 400) throw erro(previa?.message ? `a prévia recusou: ${previa.message}` : `a prévia recusou (${r.statusCode})`);
        const bloqueios = Array.isArray(previa?.bloqueios) ? previa.bloqueios : [];
        if (bloqueios.length) return { preparado: false, bloqueios: bloqueios.map((b) => ({ codigo: b?.code, campo: b?.field, motivo: b?.reason })), observacao: 'A prévia bloqueou: explique à pessoa e não diga que foi lançado.' };
      }

      // O cartão mostra o que a pessoa pediu (com os nomes dela); o vale guarda o pedido, que o Confirmar acerta
      // de novo pelo estado da hora (o grupo criado por um cartão anterior só existe depois que ele é confirmado).
      const registro = await lerRegistroDaRota(contexto.auth.clienteId, empresaId, op.rota.url, e.id);
      const passo = pendentes.length + 1;
      const ordem = passo > 1 ? [{ rotulo: 'Ordem', valor: `Passo ${passo}: confirme depois do passo ${passo - 1} (${pendentes[pendentes.length - 1].titulo})` }] : [];
      const juntas = avisos.map((a) => ({ rotulo: 'No destino', valor: a }));
      const linhas = [...ordem, ...(registro ? [registro] : []), ...linhasDoCartao(pedido, nomes, previa), ...juntas].slice(0, 20);
      const vale = assinarVale({ c: contexto.auth.clienteId, u: contexto.auth.usuarioId, e: empresaId, op: op.id, url, corpo: pedido, n: passo, exp: Date.now() + VALIDADE_VALE_MS });
      pendentes.push({ metodo: op.rota.metodo, url, opId: op.id, pedido, titulo });
      const acao = { tipo: 'lancamento', operacao: op.id, titulo, resumo: String(e.resumo).slice(0, 200), linhas, vale, perigoso: TIPOS_PERIGOSOS.includes(op.tipo), passo };
      return {
        preparado: true,
        passo,
        ...(avisos.length ? { no_destino: avisos, aviso: 'Diga isso à pessoa: no destino os animais se juntam ao grupo que já está lá e ficam com um peso médio só. Se ela queria manter pesos separados, a pesagem ou a mudança de categoria tem de ser feita antes de juntar.' } : {}),
        cartao: { titulo: acao.titulo, linhas },
        acao,
        observacao: passo > 1
          ? `O cartão (passo ${passo}) já está na tela e foi conferido como se os anteriores já estivessem lançados. NADA foi gravado ainda: diga o que vai ser lançado e que os cartões se confirmam na ordem.`
          : 'O cartão com Confirmar já está na tela. NADA foi gravado ainda: diga em uma frase o que vai ser lançado e peça para a pessoa conferir e tocar em Confirmar.',
      };
    },
  };

  // D-PROD-612: plano que trava num pasto não segue nesse pasto. Se um cartão do rebanho foi recusado (ex.: a
  // mudança de categoria no destino), outro cartão do rebanho no MESMO pasto, nesta resposta, só passa depois que
  // o recusado for refeito e passar. Antes, o chat mostrava a pesagem sem a mudança e lançava bezerros no lugar
  // de garrotes.
  const prepararUm = ferramentas.preparar_lancamento;
  /** Pasto → título do cartão do rebanho recusado nele. @type {Map<string, {opId: string, titulo: string}>} */
  const travados = new Map();
  ferramentas.preparar_lancamento = async (/** @type {any} */ e) => {
    const pastos = OPERACOES_CONFERIDAS.includes(e?.operacao) ? pastosDoCorpo(e?.corpo) : [];
    const outro = pastos.map((a) => travados.get(a)).find((t) => t && t.opId !== e.operacao);
    if (outro) {
      throw erro(`o cartão anterior neste pasto (${outro.titulo}) foi recusado; refaça-o primeiro. Não mostre os outros cartões deste pasto sem ele: o plano ficaria pela metade, com a categoria ou o peso errado`);
    }
    try {
      const r = await prepararUm(e);
      for (const a of pastos) if (travados.get(a)?.opId === e.operacao) travados.delete(a);
      return r;
    } catch (falha) {
      for (const a of pastos) travados.set(a, { opId: e.operacao, titulo: TITULOS[e.operacao] ?? e.operacao });
      throw falha;
    }
  };

  return {
    /** @param {string} nome */
    tem: (nome) => NOMES_LANCAMENTO.includes(nome),
    /** @param {string} nome @param {unknown} entrada */
    executar: async (nome, entrada) => {
      const fn = Object.prototype.hasOwnProperty.call(ferramentas, nome) ? ferramentas[/** @type {keyof typeof ferramentas} */ (nome)] : null;
      if (!fn) return { erro: `ferramenta desconhecida: ${nome}` };
      return fn(/** @type {any} */ (validarEntrada(schemas.get(nome), entrada ?? {}, nome)));
    },
  };
};

/**
 * A pessoa tocou em Confirmar: grava pela rota real, com o token dela.
 * @param {{ auth: any }} contexto
 * @param {unknown} valeBruto
 * @param {EscreverRota} escreverRota
 */
export const confirmarLancamento = async (contexto, valeBruto, escreverRota) => {
  exigirAuthContext(contexto?.auth);
  const vale = lerVale(valeBruto, contexto.auth);
  const op = LANCAVEIS.find((o) => o.id === vale.op);
  if (!op) throw valeInvalido();
  // A URL do vale tem de ser a da operação (com um id seguro no lugar de :id).
  const molde = new RegExp(`^${op.rota.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(':id', '[A-Za-z0-9_-]{1,64}')}$`);
  const empresaCerta = op.escopo === ESCOPO_TENANT ? vale.corpo?.empresa_id === undefined : vale.corpo?.empresa_id === vale.e;
  if (!molde.test(vale.url) || !empresaCerta || typeof vale.corpo?.[campoDoRecibo(op)] !== 'string') throw valeInvalido();
  for (const [campo, valor] of Object.entries(op.corpo_fixo ?? {})) if (vale.corpo?.[campo] !== valor) throw valeInvalido();
  // A permissão é conferida de novo agora (pode ter mudado nos últimos minutos); a guarda da rota confere outra vez.
  if (!operacaoPermitida(await carregarAutorizacao(/** @type {any} */ (contexto)), op)) {
    throw new AppError('ACAO_NAO_PERMITIDA', 'você não tem mais permissão para este lançamento');
  }
  const depois = typeof vale.n === 'number' && vale.n > 1 ? ` Este cartão é o passo ${vale.n}: confirme antes os anteriores, na ordem.` : '';
  // D-PROD-628: um efeito por operação lógica. A reserva (com trava no banco) recusa cartão revogado (corrigido,
  // cancelado, conversa nova), segura o segundo toque enquanto o primeiro grava e devolve o que já foi lançado sem
  // chamar a rota de novo.
  const opId = /** @type {string} */ (vale.corpo[campoDoRecibo(op)]);
  const quem = { clienteId: contexto.auth.clienteId, usuarioId: contexto.auth.usuarioId, requestId: /** @type {any} */ (contexto).requestId };
  const reserva = await reservarConfirmacao(quem, opId, { empresaId: vale.e, operacao: op.id });
  if (reserva.estado === 'revogado') {
    return { lancado: false, status: 409, mensagem: `${mensagemDeRevogado(/** @type {any} */ (reserva).motivo)}.`, code: 'ASSISTENTE_CARTAO_REVOGADO' };
  }
  if (reserva.estado === 'executando') {
    return { lancado: false, status: 409, mensagem: 'este lançamento já está sendo gravado; espere um pouco e confira antes de tocar de novo.', code: 'ASSISTENTE_CARTAO_EM_ANDAMENTO' };
  }
  if (reserva.estado === 'lancado') {
    const reg = /** @type {any} */ (reserva).registro;
    return { lancado: true, ja_lancado: true, status: 200, operacao: op.id, operation_id: opId, registro: reg && typeof reg === 'object' ? { id: reg.id ?? null, numero: reg.numero ?? null } : null };
  }
  try {
    const fim = await gravarConfirmado(contexto, vale, op, escreverRota, depois);
    await registrarResultado(quem, opId, fim.lancado ? { estado: 'lancado', status: fim.status, registro: fim.registro } : { estado: 'recusado', status: fim.status });
    return fim;
  } catch (falha) {
    // A rota não respondeu (prazo, queda): pode ter gravado. Fica incerto; o próximo Confirmar repete com o MESMO
    // operation_id, e a rota devolve o que gravou em vez de gravar de novo.
    await registrarResultado(quem, opId, { estado: 'incerto' }).catch(() => {});
    throw falha;
  }
};

/**
 * A gravação de um vale já reservado (D-PROD-596/607, sem mudança de regra).
 * @param {{ auth: any }} contexto @param {Vale} vale @param {any} op @param {EscreverRota} escreverRota @param {string} depois
 */
const gravarConfirmado = async (contexto, vale, op, escreverRota, depois) => {
  // D-PROD-607: o pedido é acertado pelo estado de AGORA (o grupo que um cartão anterior criou já existe).
  let corpoDaRota;
  try {
    corpoDaRota = await conferirRebanho(getPrismaClient(), contexto.auth.clienteId, vale.e, op.id, vale.corpo);
  } catch (e) {
    if (e instanceof AppError) return { lancado: false, status: e.status ?? 400, mensagem: `${e.message}.${depois}`, code: e.code ?? null };
    throw e;
  }
  const r = await escreverRota(op.rota.metodo, vale.url, corpoDaRota);
  const corpo = corpoDe(r);
  if (r.statusCode >= 400) {
    return { lancado: false, status: r.statusCode, mensagem: `${corpo?.message ?? 'o sistema recusou o lançamento; nada foi gravado'}${depois}`, code: corpo?.code ?? null };
  }
  const registro = corpo && typeof corpo === 'object'
    ? (corpo.item ?? corpo.entrada ?? corpo.saida ?? corpo.ajuste ?? corpo.abastecimento ?? corpo.operacao ?? corpo.liquidacao ?? corpo.movimentacao ?? corpo)
    : null;
  return {
    lancado: true,
    status: r.statusCode,
    operacao: op.id,
    operation_id: /** @type {string} */ (vale.corpo[campoDoRecibo(op)]),
    registro: registro && typeof registro === 'object' ? { id: registro.id ?? null, numero: registro.numero ?? null } : null,
  };
};
