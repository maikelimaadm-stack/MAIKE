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
import { CATALOGO, operacaoPermitida } from '../../catalogoSistema/catalogoSistema.js';
import { CAMPO_RECIBO } from '../../catalogoSistema/contratoCatalogo.js';
import {
  EXECUTAVEIS, METODOS_EXECUTAVEIS, buscarExecutavel, campoDoRecibo, ensaiarPedido, executarPedido, montarPedido, operacaoDePrevia, pedidoConfere, rodarPrevia,
} from '../../plataforma/porta/executorDeOperacoes.js';
import { validarEntrada } from './assistenteFiltros.js';
import { formatoDaRota } from './assistenteEnsaio.js';
import { FONTES } from '../../centralEventos/centralEventos.js';
import { ACOES as ACOES_AUTOMACAO } from '../automacoes/automacaoService.js';
import { OPERACOES_CONFERIDAS, REFERENCIAS_REBANHO, conferirRebanho, pastosDoCorpo } from './assistenteRebanho.js';
import { IDIOMA_DE_RESERVA, noIdioma } from '../../../../compartilhado/interacoes/capacidades.js';
import { contaDoCorpo } from '../../../../compartilhado/interacoes/contas.js';
import { criarCamposDosCadastros } from './construtor/camposDosCadastros.js';
import { comContaDaEntrada, formatoComConta, semRepetirAConta } from './contaDaEntrada.js';
import { anotarUso, papeisDoLancamento } from './documentos/documentosService.js';
import { MAX_LINHAS_DO_CARTAO, linhasQueFaltam, partirLinha } from './assistenteCartaoCompleto.js';
import { mensagemDeRevogado, registrarResultado, reservarConfirmacao } from './assistenteCartoes.js';

/** O chat grava pela porta comum do módulo único (D-PROD-750): mesmos métodos, mesmas operações. */
export const METODOS_DE_LANCAMENTO = METODOS_EXECUTAVEIS;
/** O contrato de conversa de cada operação (D-PROD-753). Quem grava e não tem contrato existe no catálogo e não se lança pela conversa. */
const CONVERSAS = new Map(CATALOGO.modulos.flatMap((m) => Object.entries(m.conversa?.operacoes ?? {})));
const LANCAVEIS = EXECUTAVEIS.filter((op) => CONVERSAS.has(op.id));
export const OPERACOES_LANCAVEIS = Object.freeze(LANCAVEIS.map((op) => op.id));

/** O vale do cartão vale por este tempo. */
export const VALIDADE_VALE_MS = 15 * 60 * 1000;
/** Quantos cartões de uma mesma resposta são conferidos juntos (o ensaio tem prazo). */
export const MAX_PASSOS_ENCADEADOS = 12;
export const TAMANHO_MAXIMO_VALE = 24000;

/**
 * D-PROD-762: criar e mudar no MAK Studio pede um documento inteiro, que só o construtor confere e mostra. Montado à mão pela
 * IA, o pedido volta recusado sem dizer à pessoa o que faltou.
 */
export const PELA_FERRAMENTA = Object.freeze(new Map([
  ...['criar', 'alterar'].map((x) => /** @type {[string, string]} */ ([`studio.definicao.${x}`, 'propor_construcao'])),
  ...['criar', 'alterar', 'confirmar', 'aprovar', 'recusar', 'passar', 'cancelar', 'excluir'].map((x) => /** @type {[string, string]} */ ([`studio.registro.${x}`, 'preparar_registro'])),
  ['studio.comentario.criar', 'comentar_registro'],
  ['studio.visao.criar', 'guardar_visao'],
]));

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
        usar_documento_de_novo: { type: 'boolean', description: 'Só depois de a pessoa dizer, com as palavras dela, que quer lançar outra vez um documento já usado.' },
      },
    },
  },
]);

export const NOMES_LANCAMENTO = Object.freeze(DEFINICOES_LANCAMENTO.map((d) => d.name));
/** Ferramentas que devolvem um cartão em `acao`: rodam em ordem, e o vale vai só para a pessoa, nunca para a IA (D-PROD-751). */
export const FERRAMENTAS_COM_CARTAO = Object.freeze(new Set(['preparar_lancamento', 'propor_construcao', 'preparar_registro', 'comentar_registro', 'guardar_visao']));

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
 * @typedef {{ v: 1, c: string, u: string, e: string, op: string, url: string, corpo: Record<string, unknown>, n?: number, d?: string[], g?: string|null, exp: number }} Vale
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

const REAL = (/** @type {any} */ v) => `R$ ${String(v).replace('.', ',')}`;
/** Como a fazenda escreve dinheiro, só enquanto o cartão é escrito (escrever é síncrono: não há mistura entre pedidos). */
let dinheiroAgora = REAL;
/** @template T @param {(v: any) => string} dinheiro @param {() => T} fn @returns {T} */
const comDinheiro = (dinheiro, fn) => { const antes = dinheiroAgora; dinheiroAgora = dinheiro; try { return fn(); } finally { dinheiroAgora = antes; } };
const MOEDA = (/** @type {any} */ v) => dinheiroAgora(v);
const NUM = (v) => String(v).replace('.', ',');
const DATA = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v)) ? String(v).slice(0, 10).split('-').reverse().join('/') : String(v));
/** Desconto ou acréscimo: `{ tipo, valor | percentual }` (D-PROD-672). @param {any} a */
const AJUSTE = (a) => (a?.tipo === 'PERCENTUAL' ? `${NUM(a.percentual)}%` : a?.valor != null ? MOEDA(a.valor) : '');
const DESPESA = Object.freeze({ FRETE: 'frete', SEGURO: 'seguro', IMPOSTO: 'imposto', DESCARGA: 'descarga', OUTRA: 'outra' });
const CONDICAO = Object.freeze({ AVISTA: 'à vista', PRAZO: 'a prazo', PARCELADO: 'parcelado' });
const UNIDADE = (u) => (u === 'KG' ? 'kg' : u === 'L' ? 'L' : String(u ?? '').toLowerCase());

/** O nome da operação para a pessoa, declarado pelo próprio módulo na parte `conversa` (D-PROD-753). @param {string} id */
const tituloDe = (id) => noIdioma(CONVERSAS.get(id)?.nomes, IDIOMA_DE_RESERVA);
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
  ['sem_leitura', 'Medidor', (v) => (v ? 'sem leitura (quebrado)' : null)],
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
  // D-PROD-752: manutenção.
  ['data_conclusao', 'Concluída em', DATA], ['leitura', 'Medidor', NUM], ['horas_parada', 'Horas parada', NUM],
  ['valor_mao_de_obra', 'Mão de obra', MOEDA], ['valor_terceiro', 'Serviço de terceiro', MOEDA],
  // D-PROD-754: o que muda o valor a pagar.
  ['valor_desconto', 'Desconto', MOEDA], ['desconto_percentual', 'Desconto', (v) => `${NUM(v)}%`],
  ['valor_acrescimo', 'Acréscimo', MOEDA], ['acrescimo_percentual', 'Acréscimo', (v) => `${NUM(v)}%`],
  ['desconto_geral', 'Desconto', AJUSTE], ['acrescimo_geral', 'Acréscimo', AJUSTE],
  ['condicao', 'Condição', (v) => CONDICAO[/** @type {keyof typeof CONDICAO} */ (v)] ?? String(v)],
]);
/** Nome dos campos que só saem pela conferência do que falta (D-PROD-754). */
const ROTULOS = Object.freeze({
  ...Object.fromEntries(CAMPOS.map(([campo, rotulo]) => [campo, rotulo])),
  itens: 'Item', linhas: 'Linha', produtos: 'Produto', maquinas: 'Máquina', mao_de_obra: 'Mão de obra', rateios: 'Rateio', parcelas: 'Parcela', despesas: 'Despesa', lotes: 'Lote', lotes_por_item: 'Lote do item',
  efeito_fisico_confirmado: 'Mercadoria já entregue', rateio_modo: 'Rateio por', rateio_escopo: 'Rateio', conteudo: 'Conteúdo', custo_zero: 'Sem custo', item_ordem: 'Item', centro_resultado_id: 'Centro de resultado',
  natureza_id: 'Natureza', cultura_id: 'Cultura', familia_id: 'Família', responsavel_usuario_id: 'Responsável', operador_id: 'Operador', servico_tipo_id: 'Serviço', duplicado_de_id: 'Copiado de',
  maquina_servico_id: 'Máquina do serviço', data_validade: 'Validade', lote_fabricante: 'Lote', codigo_barras: 'Código de barras',
});
/** Campo sem linha própria, pelo nome dele: dinheiro, percentual, data, sim ou não. @param {string} campo @param {any} v */
const ESCREVER = (campo, v) => (typeof v === 'boolean' ? (v ? 'sim' : 'não') : /^(valor|custo|preco)(_|$)/.test(campo) ? MOEDA(v) : /percentual/.test(campo) ? `${NUM(v)}%` : typeof v === 'number' || /^-?\d+\.\d+$/.test(String(v)) ? NUM(v) : DATA(v));
/** Caminhos que as linhas do cartão mostram; o resto sai por `linhasQueFaltam`. O teste confere esta lista rota por rota. */
const JA_MOSTRADOS = new Set([
  ...CAMPOS.map(([campo]) => campo),
  'bem_id', 'responsavel_usuario_id', 'tanque_id', 'produto_id', 'local_estoque_id', 'motivo_id', 'fornecedor_id', 'parceiro_id', 'area_id', 'area_origem_id', 'area_destino_id', 'area_ids', 'lotes_selecionados', 'setor_id', 'area_atual_id',
  'lote_operacional_id', 'tipo_id', 'categoria_pai_id', 'ponto_suplementacao_id', 'tipo_atividade_id', 'oficina_id', 'plano_id', 'centro_custo_id', 'financeiro', 'baixa_no_ato',
  ...['produto_id', 'posicao_id', 'categoria', 'descricao', 'quantidade', 'quantidade_contada', 'unidade', 'local_estoque_id', 'custo_unitario', 'valor_unitario', 'lote_fabricante', 'data_validade', 'desconto', 'acrescimo'].map((c) => `itens[].${c}`),
  ...['lote_id', 'categoria', 'categoria_atual', 'categoria_nova', 'sexo', 'quantidade', 'cabecas', 'peso_medio_kg', 'causa_morte', 'destino_nome'].map((c) => `linhas[].${c}`),
  ...['produto_id', 'quantidade', 'unidade', 'local_estoque_id'].map((c) => `produtos[].${c}`), 'maquinas[].bem_id', 'maquinas[].implemento_bem_id',
  ...['parceiro_id', 'quantidade', 'unidade'].map((c) => `mao_de_obra[].${c}`), ...['natureza_id', 'centro_custo_id', 'centro_resultado_id', 'valor', 'percentual'].flatMap((c) => [`rateios[].${c}`, `itens[].rateios[].${c}`]),
  'parcelas[].vencimento', 'parcelas[].valor', ...['tipo', 'descricao', 'valor', 'criterio', 'cobranca', 'fornecedor_id', 'documento_numero'].map((c) => `despesas[].${c}`),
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
  // D-PROD-752: manutenção.
  plano_id: { tipo: 'plano de manutenção', buscar: (p, c, e, l) => p.planoManutencaoBem.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, nome: true } }), rotulo: (r) => r.nome },
  // D-PROD-752 e D-PROD-760: a máquina dentro de um serviço, isto é, a atividade em que ela estava.
  maquina_servico_id: { tipo: 'máquina do serviço', buscar: (p, c, e, l) => p.maquinaServico.findMany({ where: { cliente_id: c, empresa_id: e, id: { in: l } }, select: { id: true, tipo_atividade_nome: true, area_nome: true, operador_nome: true } }), rotulo: (r) => [r.tipo_atividade_nome, r.area_nome, r.operador_nome].filter(Boolean).join(' · ') },
  tipo_atividade_id: { tipo: 'tipo de atividade', buscar: (p, c, _e, l) => p.tipoAtividade.findMany({ where: { cliente_id: c, id: { in: l } }, select: { id: true, nome: true } }), rotulo: (r) => r.nome },
};
// D-PROD-753: módulo novo declara como se lê o nome do cadastro dele, sempre dentro deste tenant. Nunca troca um leitor daqui.
for (const { leitor: l, descricao } of CATALOGO.cadastros) {
  if (!l || Object.hasOwn(LEITORES, l.campo)) continue;
  LEITORES[l.campo] = {
    tipo: descricao, rotulo: (r) => String(r[l.nome]),
    buscar: (p, c, e, ids) => p[l.modelo].findMany({ where: { cliente_id: c, ...(l.por_empresa ? { empresa_id: e } : {}), id: { in: ids } }, select: { id: true, [l.nome]: true } }),
  };
}
/** Campos com outro nome que são lidos pelo mesmo leitor. */
const SINONIMOS = Object.freeze({
  area_destino_id: 'area_id', area_origem_id: 'area_id', area_ids: 'area_id', lote_id: 'posicao_id', lotes_selecionados: 'posicao_id',
  categoria_manejo_id_atual: 'categoria_manejo_id', categoria_manejo_id_novo: 'categoria_manejo_id',
  area_atual_id: 'area_id', implemento_bem_id: 'bem_id', produto_ids: 'produto_id',
  proprietario_parceiro_id: 'parceiro_id', fornecedor_parceiro_id: 'parceiro_id',
  // D-PROD-608: o operador é um funcionário (cadastro de parceiros) e o serviço da máquina é um tipo de atividade.
  operador_id: 'fornecedor_id', servico_tipo_id: 'tipo_atividade_id', oficina_id: 'parceiro_id',
  // D-PROD-760: quem abasteceu é um funcionário.
  responsavel_id: 'fornecedor_id',
});
/** @param {string} campo */
export const leitorDoCampo = (campo) => {
  const nome = Object.prototype.hasOwnProperty.call(SINONIMOS, campo) ? SINONIMOS[/** @type {keyof typeof SINONIMOS} */ (campo)] : campo;
  return Object.prototype.hasOwnProperty.call(LEITORES, nome) ? nome : null;
};

/**
 * O registro do `:id` da rota (o lançamento, o título, a baixa), lido neste tenant e nesta empresa. Id de outro
 * lugar = recusa; operação sem leitor aqui fica com a rota real (que confere o tenant de qualquer jeito).
 * @type {Record<string, { tipo: string, titulo?: (r: any) => string, buscar: (p: any, c: string, e: string, id: string) => Promise<any>, rotulo: (r: any) => string }>}
 */
const REGISTRO_DA_ROTA = {
  '/operacoes-financeiras/:id': { tipo: 'lançamento financeiro', buscar: (p, c, e, id) => p.operacaoFinanceira.findFirst({ where: { cliente_id: c, empresa_id: e, id }, select: { numero: true } }), rotulo: (r) => `nº ${r.numero}` },
  '/titulos-financeiros/:id': { tipo: 'título', buscar: (p, c, e, id) => p.tituloFinanceiro.findFirst({ where: { cliente_id: c, empresa_id: e, id }, select: { vencimento: true, valor: true } }), rotulo: (r) => `${MOEDA(String(r.valor))} · vence ${DATA(r.vencimento.toISOString())}` },
  '/automacoes/:id': { tipo: 'automação', buscar: (p, c, e, id) => p.automacao.findFirst({ where: { cliente_id: c, empresa_id: e, id }, select: { nome: true, ativo: true } }), rotulo: (r) => `${r.nome}${r.ativo ? '' : ' (desligada)'}` },
  // Definição do MAK Studio vale para o cliente, não para uma fazenda.
  '/studio/definicoes/:id': { tipo: 'nada criado no MAK Studio', titulo: (r) => TIPO_NO_STUDIO[r.tipo] ?? 'No MAK Studio', buscar: (p, c, _e, id) => p.definicao.findFirst({ where: { cliente_id: c, id }, select: { nome: true, tipo: true } }), rotulo: (r) => r.nome },
  '/liquidacoes-financeiras/:id': { tipo: 'baixa', buscar: (p, c, e, id) => p.liquidacaoFinanceira.findFirst({ where: { cliente_id: c, empresa_id: e, id }, select: { valor: true, data: true } }), rotulo: (r) => `${MOEDA(String(r.valor))} em ${DATA(r.data.toISOString())}` },
};
const TIPO_NO_STUDIO = Object.freeze(/** @type {Record<string, string>} */ ({ modulo: 'Módulo', aplicativo: 'Aplicativo', extensao: 'Campos novos em', relatorio: 'Relatório', automacao: 'Automação' }));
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
const lerNomes = (clienteId, empresaId, opId, corpo) => nomesDosIds(clienteId, empresaId, opId, idsDoCorpo(corpo), (tipo, id) => {
  throw erro(`não achei ${tipo} com o id ${id} nesta fazenda; consulte antes e use o id que a consulta devolver`);
});
/** @param {string} clienteId @param {string} empresaId @param {string} opId @param {Record<string, Set<string>>} ids @param {(tipo: string, id: string) => string} semNome */
const nomesDosIds = async (clienteId, empresaId, opId, ids, semNome) => {
  const p = getPrismaClient();
  /** @type {Record<string, Map<string, string>>} */
  const nomes = {};
  await Promise.all(Object.entries(ids).map(async ([campo, conjunto]) => {
    const leitor = LEITORES[campo];
    const lista = [...conjunto];
    nomes[campo] = new Map();
    const achados = await leitor.buscar(p, clienteId, empresaId, lista, opId);
    for (const r of achados) nomes[campo].set(r.id, leitor.rotulo(r));
    for (const id of lista) if (!nomes[campo].has(id)) nomes[campo].set(id, semNome(leitor.tipo, id));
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
  return { rotulo: leitor.titulo?.(r) ?? ROTULO_REGISTRO[/** @type {keyof typeof ROTULO_REGISTRO} */ (base)], valor: leitor.rotulo(r) };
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
    if (valor !== undefined && valor !== null && String(valor).trim() !== '') linhas.push(...partirLinha(rotulo, String(valor)));
  };
  const mostrarParcelas = (/** @type {any[]} */ ps) => {
    for (let i = 0; i < ps.length; i += 6) {
      const ate = Math.min(i + 6, ps.length);
      add(ps.length === 1 ? 'Parcela' : i === 0 ? `${ps.length} parcelas` : `Parcelas ${i + 1} a ${ate}`, ps.slice(i, ate).map((pa) => `${DATA(pa?.vencimento)} ${MOEDA(pa?.valor)}`).join(' · '));
    }
  };
  add('Máquina', corpo.bem_id && nome('bem_id', corpo.bem_id));
  add('Tanque', corpo.tanque_id && nome('tanque_id', corpo.tanque_id));
  add('Atividade', corpo.maquina_servico_id && nome('maquina_servico_id', corpo.maquina_servico_id));
  add('Responsável', corpo.responsavel_id && nome('responsavel_id', corpo.responsavel_id));
  add('Responsável', corpo.responsavel_usuario_id && nome('responsavel_usuario_id', corpo.responsavel_usuario_id));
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
  add('Oficina', corpo.oficina_id && nome('oficina_id', corpo.oficina_id));
  add('Plano', corpo.plano_id && nome('plano_id', corpo.plano_id));
  add('Centro de custo', corpo.centro_custo_id && nome('centro_custo_id', corpo.centro_custo_id));
  for (const [campo, rotulo, formatar] of CAMPOS) if (corpo[campo] !== undefined && corpo[campo] !== null) add(rotulo, formatar(corpo[campo]));
  // D-PROD-754: o que muda o valor vem antes dos itens, para nunca ficar no fim de uma nota comprida.
  const despesas = Array.isArray(corpo.despesas) ? corpo.despesas : [];
  despesas.forEach((d, n) => add(despesas.length > 1 ? `Despesa ${n + 1}` : 'Despesa', [
    d?.tipo ? DESPESA[/** @type {keyof typeof DESPESA} */ (d.tipo)] ?? d.tipo : null, d?.descricao ?? null, d?.valor != null ? MOEDA(d.valor) : null,
    d?.criterio ? `rateada por ${d.criterio === 'QUANTIDADE' ? 'quantidade' : 'valor'}` : null, d?.cobranca ? (d.cobranca === 'FORA_DO_DOCUMENTO' ? 'cobrada à parte' : 'nesta nota') : null,
    d?.fornecedor_id ? nome('fornecedor_id', d.fornecedor_id) : null, d?.documento_numero ? `documento ${d.documento_numero}` : null,
  ].filter(Boolean).join(' · ')));
  const parcelas = Array.isArray(corpo.parcelas) ? corpo.parcelas : [];
  mostrarParcelas(parcelas);
  if (corpo.baixa_no_ato) add(corpo.data_saida || corpo.direcao === 'RECEBER' ? 'Recebido no ato' : 'Pago no ato', [corpo.baixa_no_ato.metodo, corpo.baixa_no_ato.data ? DATA(corpo.baixa_no_ato.data) : null, corpo.baixa_no_ato.referencia ?? null].filter(Boolean).join(' · '));
  // O lançamento financeiro que nasce junto com a entrada ou a saída tem as próprias linhas, com o mesmo cuidado.
  if (corpo.financeiro) {
    const { documento, ...resto } = corpo.financeiro;
    for (const l of linhasDoCartao({ ...(documento ?? {}), ...resto }, nomes)) add(l.rotulo === '…' ? '…' : `Financeiro: ${l.rotulo}`, l.valor);
  }
  const itens = Array.isArray(corpo.itens) ? corpo.itens : [];
  if (itens.length > 5) add('Total de itens', itens.length);
  itens.forEach((i, n) => {
    const qtd = i?.quantidade ?? i?.quantidade_contada;
    const partes = [
      i?.produto_id ? nome('produto_id', i.produto_id) : null,
      i?.posicao_id ? nome('posicao_id', i.posicao_id) : null,
      i?.categoria && !(i?.posicao_id && nome('posicao_id', i.posicao_id).includes(i.categoria)) ? i.categoria : null,
      i?.descricao ?? null,
      qtd !== undefined ? `${NUM(qtd)} ${i?.posicao_id || (corpo.area_destino_id && i?.categoria) ? 'cab.' : UNIDADE(i?.unidade)}${i?.quantidade_contada !== undefined ? ' contados' : ''}`.trim() : null,
      i?.local_estoque_id ? `no ${nome('local_estoque_id', i.local_estoque_id)}` : null,
      i?.custo_unitario != null ? `a ${MOEDA(i.custo_unitario)}` : null,
      i?.valor_unitario != null ? `a ${MOEDA(i.valor_unitario)}` : null,
      AJUSTE(i?.desconto) ? `desconto de ${AJUSTE(i.desconto)}` : null,
      AJUSTE(i?.acrescimo) ? `acréscimo de ${AJUSTE(i.acrescimo)}` : null,
      i?.lote_fabricante ? `lote ${i.lote_fabricante}` : null,
      i?.data_validade ? `vence ${DATA(i.data_validade)}` : null,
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
      l?.categoria ?? null,
      l?.categoria_atual && l.categoria_atual !== l?.categoria ? l.categoria_atual : null,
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
  const mostrarRateios = (/** @type {any} */ lista, /** @type {string} */ de) => (Array.isArray(lista) ? lista : []).forEach((/** @type {any} */ r, /** @type {number} */ n) => {
    const partes = [
      r?.natureza_id ? nome('natureza_id', r.natureza_id) : null,
      r?.centro_custo_id ? nome('centro_custo_id', r.centro_custo_id) : null,
      r?.centro_resultado_id ? nome('centro_resultado_id', r.centro_resultado_id) : null,
      r?.valor != null ? MOEDA(r.valor) : null,
      r?.percentual != null ? `${NUM(r.percentual)}%` : null,
    ].filter(Boolean);
    add(`${lista.length > 1 ? `Rateio ${n + 1}` : 'Rateio'}${de}`, partes.join(' · '));
  });
  mostrarRateios(corpo.rateios, '');
  itens.forEach((i, n) => mostrarRateios(i?.rateios, itens.length > 1 ? ` do item ${n + 1}` : ' do item'));
  const plano = previa?.plano;
  if (plano?.estoque?.saldo_local) add('Saldo no depósito', `${NUM(plano.estoque.saldo_local)} ${UNIDADE(plano.estoque.unidade)}`);
  if (plano?.custo_total) add('Custo estimado', MOEDA(plano.custo_total));
  // Prévia do financeiro (a confirmação só manda { versao }): o valor, as parcelas e o que mexe no estoque.
  if (plano?.valor_total !== undefined && plano?.valor_total !== null) add('Valor total', MOEDA(plano.valor_total));
  if (!parcelas.length && Array.isArray(plano?.parcelas)) mostrarParcelas(plano.parcelas);
  const efeito = (e) => [e?.produto_nome ?? (e?.produto_id ? nome('produto_id', e.produto_id) : null), e?.kg !== undefined && e?.kg !== null ? `${NUM(e.kg)} kg` : null, e?.local_nome ? `no ${e.local_nome}` : null].filter(Boolean).join(' · ');
  const entradas = Array.isArray(plano?.efeitos_estoque?.entradas) ? plano.efeitos_estoque.entradas : [];
  const saidas = Array.isArray(plano?.efeitos_estoque?.saidas) ? plano.efeitos_estoque.saidas : [];
  entradas.forEach((e, n) => add(entradas.length > 1 ? `Entra no estoque ${n + 1}` : 'Entra no estoque', efeito(e)));
  saidas.forEach((e, n) => add(saidas.length > 1 ? `Sai do estoque ${n + 1}` : 'Sai do estoque', efeito(e)));
  linhas.push(...linhasQueFaltam(corpo, JA_MOSTRADOS, { rotulos: ROTULOS, escrever: (campo, v) => (nomes[campo] ? nome(campo, v) : ESCREVER(campo, v)) }));
  return linhas;
};

/** Como o país da fazenda escreve a moeda dela. @param {string} clienteId @param {string} empresaId @returns {Promise<(v: any) => string>} */
const dinheiroDaFazenda = async (clienteId, empresaId) => {
  const p = await getPrismaClient().perfilFinanceiroEmpresa.findUnique({ where: { cliente_id_empresa_id: { cliente_id: clienteId, empresa_id: empresaId } }, select: { moeda: true, locale: true } });
  if (!p || p.moeda === 'BRL') return REAL;
  const f = new Intl.NumberFormat(p.locale, { style: 'currency', currency: p.moeda, maximumFractionDigits: 8 });
  return (v) => (/^-?\d+(\.\d+)?$/.test(String(v)) ? f.format(/** @type {any} */ (String(v))) : `${p.moeda} ${v}`);
};

/**
 * D-PROD-757: o papel de onde o lançamento saiu e, se for o caso, o que não bate com ele. Vem no alto do cartão.
 * @param {Awaited<ReturnType<typeof papeisDoLancamento>>} papeis @param {any} pedido
 */
const linhasDoPapel = (papeis, pedido) => {
  const aviso = (/** @type {string} */ valor) => ({ rotulo: 'Atenção', valor });
  let conta = null;
  try { conta = contaDoCorpo(pedido, papeis?.papel, { casas: papeis?.casas }); } catch { conta = null; }
  // A conta a pagar é copiada da entrada: o valor dela tem de estar escrito.
  const aPagar = pedido.financeiro && conta?.calculado ? [{ rotulo: 'Conta a pagar', valor: MOEDA(conta.calculado) }] : [];
  if (!papeis) return aPagar;
  const difere = (/** @type {string} */ qual) => conta?.diferencas.find((d) => d.conta === qual);
  const [total, parcelas] = [difere('total'), difere('parcelas')];
  return [
    ...(papeis.usado ? [aviso(`Este documento já foi usado em ${DATA(papeis.usado.em)}${papeis.usado.numero ? ` (nº ${papeis.usado.numero})` : ''}`)] : []),
    ...(total ? [aviso(`O documento soma ${MOEDA(total.lido)} e este lançamento soma ${MOEDA(total.esperado)}`)] : []),
    ...(parcelas ? [aviso(`As parcelas somam ${MOEDA(parcelas.lido)} e o documento, ${MOEDA(parcelas.esperado)}`)] : []),
    { rotulo: papeis.nomes.length > 1 ? 'Arquivos' : 'Arquivo', valor: papeis.nomes.join(', ') },
    ...aPagar,
  ];
};

/**
 * Pedidos já guardados (as propostas das automações) escritos para a pessoa conferir: o nome da operação e as linhas do
 * cartão. Aqui o que falta não recusa: cadastro que saiu depois aparece como "não encontrado", e quem recusa é a rota.
 * @param {string} clienteId @param {string} empresaId @param {ReadonlyArray<{ operacao: string, corpo: any }>} pedidos
 */
export const pedidosEmLinhas = async (clienteId, empresaId, pedidos) => {
  if (!pedidos.length) return [];
  /** @type {Map<string, Record<string, Set<string>>>} */
  const porOperacao = new Map();
  for (const { operacao, corpo } of pedidos) {
    const ids = porOperacao.get(operacao) ?? {};
    for (const [campo, conjunto] of Object.entries(idsDoCorpo(corpo))) ids[campo] = new Set([...(ids[campo] ?? []), ...conjunto]);
    porOperacao.set(operacao, ids);
  }
  /** @type {Map<string, Record<string, Map<string, string>>>} */
  const nomes = new Map();
  for (const [operacao, ids] of porOperacao) nomes.set(operacao, await nomesDosIds(clienteId, empresaId, operacao, ids, (tipo) => `${tipo} não encontrado`));
  const dinheiro = await dinheiroDaFazenda(clienteId, empresaId);
  return comDinheiro(dinheiro, () => pedidos.map(({ operacao, corpo }) => ({ nome: tituloDe(operacao) ?? null, linhas: linhasDoCartao(corpo, nomes.get(operacao) ?? {}) })));
};

// ─── ferramentas ────────────────────────────────────────────────────────────

/** Tira do formato o que o sistema põe sozinho. @param {any} schema @param {string[]} [fixos] campos do `corpo_fixo` */
/** Campos que a rota ainda aceita só vazios (o vínculo do abastecimento com a atividade saiu, D-PROD-383): o chat não vê nem manda. */
// D-PROD-671: o vínculo com uma entrada/saída do Estoque não vem pelo chat (sem leitor de documento do Estoque no tenant); pelo chat a confirmação gera o estoque como antes.
// D-PROD-781: os campos criados no MAK Studio vêm pelo nome, em `campos_criados`; os códigos e a versão quem põe é o servidor.
export const CAMPOS_FORA_DO_CHAT = Object.freeze(['apontamento_id', 'vinculo_estoque_id', 'extras', 'extras_versao']);

const semAutomaticos = (schema, fixos = []) => {
  if (!schema || typeof schema !== 'object') return schema ?? null;
  const fora = new Set(['empresa_id', 'operation_id', ...CAMPOS_FORA_DO_CHAT, ...fixos]);
  const props = Object.fromEntries(Object.entries(schema.properties ?? {}).filter(([c]) => !fora.has(c)));
  return { ...schema, properties: props, required: (schema.required ?? []).filter((c) => !fora.has(c)) };
};

/**
 * D-PROD-628: a operação lógica de um vale (o recibo que a rota usa para não gravar duas vezes) e a operação do
 * catálogo. Vale de operação desconhecida ou sem recibo: `null`. Pura (não confere assinatura).
 * @param {{ op?: string, corpo?: Record<string, unknown> } | null | undefined} vale
 * @returns {{ opId: string, operacao: string } | null}
 */
export const reciboDoVale = (vale) => {
  const op = buscarExecutavel(vale?.op);
  const recibo = op ? vale?.corpo?.[campoDoRecibo(op)] : undefined;
  return op && typeof recibo === 'string' && recibo ? { opId: recibo, operacao: op.id } : null;
};

/** @typedef {import('../../plataforma/porta/executorDeOperacoes.js').EscreverRota} EscreverRota */
/** @typedef {Array<{ rotulo: string, valor: string }>} Linhas @typedef {Linhas | ((resposta: any) => Linhas)} LinhasDoCartao prontas, ou feitas com o que a rota respondeu no ensaio (`null` quando ele não rodou) */
/** @typedef {import('../../plataforma/porta/executorDeOperacoes.js').EnsaiarRotas} EnsaiarRotas */

/**
 * @param {any} contexto
 * @param {string} empresaId empresa JÁ conferida no tenant (criarExecutor)
 * @param {EscreverRota | null | undefined} escreverRota
 * @param {EnsaiarRotas | null} [ensaiarRotas]
 * @param {readonly string[]} [documentos] D-PROD-757: os papéis anexados à pergunta, de onde o lançamento saiu
 * @param {Parameters<typeof criarCamposDosCadastros>[2]} [chamarRota] D-PROD-781: por onde se leem os campos criados nos cadastros
 */
export const criarExecutorLancamentos = (contexto, empresaId, escreverRota, ensaiarRotas = null, documentos = [], chamarRota = null) => {
  const camposCriados = criarCamposDosCadastros(contexto, empresaId, chamarRota);
  /** Cartões já preparados nesta resposta, na ordem (D-PROD-607: o seguinte é conferido depois deles). @type {Array<{ metodo: string, url: string, opId: string, pedido: any, titulo: string }>} */
  const pendentes = [];
  /** Um papel pode dar mais de um lançamento na MESMA resposta (um comprovante que paga dois títulos); depois dela, é repetição. */
  const grupo = randomUUID();
  /** @type {Promise<any> | null} */
  let autorizacao = null;
  const aut = () => (autorizacao ??= carregarAutorizacao(contexto));
  const schemas = new Map(DEFINICOES_LANCAMENTO.map((d) => [d.name, d.input_schema]));

  const operacaoDaPessoa = async (id) => {
    const op = buscarExecutavel(id);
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
        corpo: semAutomaticos(formatoComConta(op.id, f?.body), [...Object.keys(op.corpo_fixo ?? {}), op.recibo?.campo ?? CAMPO_RECIBO]),
        ...(REFERENCIAS_REBANHO[/** @type {keyof typeof REFERENCIAS_REBANHO} */ (op.id)] ? { tambem_aceita: REFERENCIAS_REBANHO[/** @type {keyof typeof REFERENCIAS_REBANHO} */ (op.id)] } : {}),
        ...await camposCriados.formato(op.id),
        observacao: 'Siga o tipo de cada campo: onde o formato pede texto, decimais vão como texto ("12.5"); onde pede número, número. Datas como "AAAA-MM-DD". Ids de consultas. O sistema põe empresa_id, operation_id, o id do cadastro novo e os campos fixos da operação.',
      };
    },
    /** `extra.linhas` (D-PROD-751): quem já conhece o que vai ser gravado (o construtor) manda as linhas do cartão. */
    preparar_lancamento: async (/** @type {any} */ e, /** @type {{ linhas?: LinhasDoCartao }} */ extra = {}) => {
      const op = await operacaoDaPessoa(e.operacao);
      if (!escreverRota) throw erro('lançamento indisponível agora');
      if (!e.corpo || typeof e.corpo !== 'object' || Array.isArray(e.corpo)) throw erro('corpo tem de ser um objeto');
      const criados = await camposCriados.separar(op.id, e.corpo);
      const montado = montarPedido(op, { id: e.id, corpo: criados.corpo, empresaId, foraDoPedido: CAMPOS_FORA_DO_CHAT });
      const { url } = montado;
      const nativos = comContaDaEntrada(op.id, montado.pedido);
      const pedido = criados.extras ? { ...nativos, ...criados.extras } : nativos;
      // D-PROD-757: o papel de onde isto saiu. O mesmo comprovante ou a mesma nota não vira dois lançamentos sem a pessoa dizer.
      const papeis = await papeisDoLancamento(contexto.auth, empresaId, documentos, op.id);
      if (papeis?.usado && e.usar_documento_de_novo !== true) {
        return { preparado: false, ja_usado: papeis.usado, observacao: 'Este documento já deu origem a um lançamento igual a este. Diga quando foi e o número, e pergunte se é mesmo para lançar outra vez. Não prepare sem essa resposta.' };
      }
      const titulo = tituloDe(op.id) ?? op.descricao;
      // Ids que a IA citou têm de ser deste tenant (e o cartão mostra os nomes) ANTES de rodar qualquer rota.
      const nomes = await lerNomes(contexto.auth.clienteId, empresaId, op.id, nativos);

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
      /** @type {any} */
      let resposta = null;
      const cadeia = [...pendentes.slice(-(MAX_PASSOS_ENCADEADOS - 1)), { metodo: op.rota.metodo, url, opId: op.id, pedido, titulo }]
        .map((p) => ({ ...p, ajustar: ajustar(p), aoPassar: (/** @type {any} */ r) => { resposta = r; } }));
      const corpo = await ensaiarPedido(cadeia, { escreverRota, ensaiarRotas });

      const opPrevia = operacaoDePrevia(op);
      const previa = await rodarPrevia(op, { id: e.id, corpo, aceitos: opPrevia ? formatoDaRota(opPrevia.rota.metodo, opPrevia.rota.url)?.body?.properties : null }, escreverRota);
      const bloqueios = Array.isArray(previa?.bloqueios) ? previa.bloqueios : [];
      if (bloqueios.length) return { preparado: false, bloqueios: bloqueios.map((b) => ({ codigo: b?.code, campo: b?.field, motivo: b?.reason })), observacao: 'A prévia bloqueou: explique à pessoa e não diga que foi lançado.' };

      // O cartão mostra o que a pessoa pediu (com os nomes dela); o vale guarda o pedido, que o Confirmar acerta
      // de novo pelo estado da hora (o grupo criado por um cartão anterior só existe depois que ele é confirmado).
      const registro = await lerRegistroDaRota(contexto.auth.clienteId, empresaId, op.rota.url, e.id);
      const passo = pendentes.length + 1;
      const ordem = passo > 1 ? [{ rotulo: 'Ordem', valor: `Passo ${passo}: confirme depois do passo ${passo - 1} (${pendentes[pendentes.length - 1].titulo})` }] : [];
      const juntas = avisos.map((a) => ({ rotulo: 'No destino', valor: a }));
      const dinheiro = await dinheiroDaFazenda(contexto.auth.clienteId, empresaId);
      const linhas = [...ordem, ...(registro ? [registro] : []), ...comDinheiro(dinheiro, () => linhasDoPapel(papeis, pedido)), ...((typeof extra.linhas === 'function' ? extra.linhas(resposta) : extra.linhas) ?? [...comDinheiro(dinheiro, () => linhasDoCartao(semRepetirAConta(op.id, nativos), nomes, previa)), ...criados.linhas(resposta)]), ...juntas];
      // Nunca se corta: o que não cabe num cartão não se confirma (D-PROD-754).
      if (linhas.length > MAX_LINHAS_DO_CARTAO) throw erro('ficou grande demais para um cartão só; divida em partes');
      const vale = assinarVale({ c: contexto.auth.clienteId, u: contexto.auth.usuarioId, e: empresaId, op: op.id, url, corpo: pedido, n: passo, ...(papeis ? { d: papeis.ids, g: papeis.usado ? null : grupo } : {}), exp: Date.now() + VALIDADE_VALE_MS });
      if (vale.length > TAMANHO_MAXIMO_VALE) throw erro('ficou grande demais para um cartão só; divida em partes');
      pendentes.push({ metodo: op.rota.metodo, url, opId: op.id, pedido, titulo });
      const acao = { tipo: 'lancamento', operacao: op.id, titulo, resumo: String(e.resumo).slice(0, 200), linhas, vale, perigoso: TIPOS_PERIGOSOS.includes(op.tipo), passo };
      return {
        preparado: true,
        passo,
        ...(avisos.length ? { no_destino: avisos, aviso: 'Diga isso à pessoa: no destino os animais se juntam ao grupo que já está lá e ficam com um peso médio só. Se ela queria manter pesos separados, a pesagem ou a mudança de categoria tem de ser feita antes de juntar.' } : {}),
        // A pessoa vê tudo na tela; à IA, que escreveu o pedido, bastam as primeiras.
        cartao: { titulo: acao.titulo, linhas: linhas.slice(0, 20), ...(linhas.length > 20 ? { mais_linhas_na_tela: linhas.length - 20 } : {}) },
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
  ferramentas.preparar_lancamento = async (/** @type {any} */ e, extra = {}) => {
    const pastos = OPERACOES_CONFERIDAS.includes(e?.operacao) ? pastosDoCorpo(e?.corpo) : [];
    const outro = pastos.map((a) => travados.get(a)).find((t) => t && t.opId !== e.operacao);
    if (outro) {
      throw erro(`o cartão anterior neste pasto (${outro.titulo}) foi recusado; refaça-o primeiro. Não mostre os outros cartões deste pasto sem ele: o plano ficaria pela metade, com a categoria ou o peso errado`);
    }
    try {
      const r = await prepararUm(e, extra);
      for (const a of pastos) if (travados.get(a)?.opId === e.operacao) travados.delete(a);
      return r;
    } catch (falha) {
      for (const a of pastos) travados.set(a, { opId: e.operacao, titulo: tituloDe(e.operacao) ?? e.operacao });
      throw falha;
    }
  };

  return {
    /** @param {string} nome */
    tem: (nome) => NOMES_LANCAMENTO.includes(nome),
    /** Uso do servidor (não é ferramenta da IA): prepara com as linhas do cartão já prontas. @param {any} e @param {{ linhas: LinhasDoCartao }} extra */
    preparar: (e, extra) => ferramentas.preparar_lancamento(validarEntrada(schemas.get('preparar_lancamento'), e, 'preparar_lancamento'), extra),
    /** @param {string} nome @param {unknown} entrada */
    executar: async (nome, entrada) => {
      const fn = Object.prototype.hasOwnProperty.call(ferramentas, nome) ? ferramentas[/** @type {keyof typeof ferramentas} */ (nome)] : null;
      if (!fn) return { erro: `ferramenta desconhecida: ${nome}` };
      const outra = PELA_FERRAMENTA.get(/** @type {any} */ (entrada)?.operacao);
      if (outra) throw erro(`isto se prepara com ${outra}, não por aqui`);
      return fn(/** @type {any} */ (validarEntrada(schemas.get(nome), entrada ?? {}, nome)));
    },
  };
};

/**
 * D-PROD-781 — o que o Confirmar criou ou mudou no MAK Studio, para o chat abrir a tela certa. Não achar não muda a resposta.
 * @param {string} clienteId @param {Vale} vale @param {any} registro o que a rota devolveu
 * @returns {Promise<{ no_studio?: import('./assistenteConversa.js').NoStudio }>}
 */
const noStudio = async (clienteId, vale, registro) => {
  if (vale.url === '/studio/registros') {
    const { modulo_id, registro_id, ambiente, acao } = /** @type {any} */ (vale.corpo);
    return acao === 'excluir' ? {} : { no_studio: { tipo: 'registro', id: registro_id, modulo: modulo_id, ...(ambiente === 'teste' ? { teste: true } : {}) } };
  }
  // D-PROD-839: o comentário e a visão abrem a lista do módulo em que ficaram.
  if (vale.op === 'studio.comentario.criar' || vale.op === 'studio.visao.criar') {
    const { modulo_id, ambiente } = /** @type {any} */ (vale.corpo);
    const [tipo, id] = vale.op === 'studio.visao.criar' ? ['visao', registro?.id] : ['comentario', vale.url.split('/')[3]];
    return { no_studio: { tipo, id: id ?? modulo_id, modulo: modulo_id, ...(ambiente === 'teste' ? { teste: true } : {}) } };
  }
  if (!vale.url.startsWith('/studio/definicoes')) return {};
  const id = vale.url.split('/')[3] ?? registro?.id;
  if (typeof id !== 'string' || !id) return {};
  const d = await getPrismaClient().definicao.findFirst({ where: { cliente_id: clienteId, id }, select: { id: true, tipo: true } }).catch(() => null);
  return d ? { no_studio: { tipo: d.tipo, id: d.id } } : {};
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
  const op = buscarExecutavel(vale.op);
  if (!op) throw valeInvalido();
  if (!pedidoConfere(op, { url: vale.url, corpo: vale.corpo, empresaId: vale.e })) throw valeInvalido();
  // A permissão é conferida de novo agora (pode ter mudado nos últimos minutos); a guarda da rota confere outra vez.
  if (!operacaoPermitida(await carregarAutorizacao(/** @type {any} */ (contexto)), op)) {
    throw new AppError('ACAO_NAO_PERMITIDA', 'você não tem mais permissão para este lançamento');
  }
  // D-PROD-757: o mesmo papel virou lançamento por outro cartão depois que este foi preparado. `g` nulo = a pessoa já disse que é de novo.
  if (vale.d?.length && vale.g) {
    const papeis = await papeisDoLancamento(contexto.auth, vale.e, vale.d, op.id).catch(() => null);
    const usado = papeis?.usado;
    if (usado && !papeis?.usos.some((u) => u.grupo === vale.g)) return { lancado: false, status: 409, mensagem: `este documento já virou lançamento${usado.numero ? ` (nº ${usado.numero})` : ''} depois que este cartão foi preparado; nada foi gravado.`, code: 'ASSISTENTE_DOCUMENTO_JA_USADO' };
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
    return { lancado: true, ja_lancado: true, status: 200, operacao: op.id, operation_id: opId, registro: reg && typeof reg === 'object' ? { id: reg.id ?? null, numero: reg.numero ?? null } : null, ...(await noStudio(contexto.auth.clienteId, vale, reg)) };
  }
  try {
    const gravado = await gravarConfirmado(contexto, vale, op, escreverRota, depois);
    const fim = gravado.lancado ? { ...gravado, ...(await noStudio(contexto.auth.clienteId, vale, /** @type {any} */ (gravado).registro)) } : gravado;
    if (fim.lancado && vale.d?.length) await anotarUso(contexto.auth, vale.e, vale.d, { operacao: op.id, grupo: vale.g, registro: fim.registro }).catch(() => {});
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
  return executarPedido(op, { url: vale.url, corpo: corpoDaRota, complemento: depois }, escreverRota);
};
