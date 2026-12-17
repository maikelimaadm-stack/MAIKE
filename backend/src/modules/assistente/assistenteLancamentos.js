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
 * Fora do catálogo não existe lançamento: módulo que se declarar no catálogo já fica lançável aqui.
 */

import { createHmac, hkdfSync, randomUUID, timingSafeEqual } from 'node:crypto';

import { env } from '../../config/env.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { carregarAutorizacao } from '../../shared/auth/autorizacaoTela.js';
import { AppError } from '../../shared/errors/AppError.js';
import { CATALOGO, operacaoGrava, operacaoPermitida } from '../../catalogoSistema/catalogoSistema.js';
import { CAMPO_RECIBO } from '../../catalogoSistema/contratoCatalogo.js';
import { validarEntrada } from './assistenteFiltros.js';
import { formatoDaRota } from './assistenteEnsaio.js';

/** Operações que o chat pode preparar: as do catálogo que gravam, por POST. */
const LANCAVEIS = CATALOGO.operacoes.filter((op) => operacaoGrava(op) && op.rota.metodo === 'POST');
export const OPERACOES_LANCAVEIS = Object.freeze(LANCAVEIS.map((op) => op.id));

/** O vale do cartão vale por este tempo. */
export const VALIDADE_VALE_MS = 15 * 60 * 1000;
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
      'Prepara um lançamento (entrada, saída ou ajuste de estoque, abastecimento, exclusão, cancelamento…) e mostra à pessoa um cartão com Confirmar. NÃO grava: só grava quando a pessoa tocar em Confirmar. Ids vêm de consultas (consultar_sistema), nunca invente. Números decimais vão como texto ("12.5"). Para operação com :id na rota (excluir, cancelar), mande id. Em resumo, uma frase curta do que vai ser lançado.',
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
 * @typedef {{ v: 1, c: string, u: string, e: string, op: string, url: string, corpo: Record<string, unknown>, exp: number }} Vale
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
});

/** Campos simples mostrados no cartão, na ordem. @type {ReadonlyArray<[string, string, (v: any) => string]>} */
const CAMPOS = Object.freeze([
  ['data_entrada', 'Data', DATA], ['data_saida', 'Data', DATA], ['data_operacional', 'Data', DATA],
  ['documento_numero', 'Documento', String], ['quantidade', 'Quantidade', NUM], ['medidor_leitura', 'Medidor', NUM],
  ['tanque_cheio', 'Tanque cheio', (v) => (v ? 'sim' : 'não')], ['custo_total', 'Custo total', MOEDA],
  ['motivo', 'Motivo', String], ['observacao', 'Observação', String],
]);

/**
 * Lê os nomes de tudo que o corpo cita, SÓ deste tenant (e desta empresa, onde a tabela tem empresa).
 * Id citado que não é da fazenda = recusa: a IA não pode lançar em cadastro de outro lugar nem inventado.
 * @param {string} clienteId @param {string} empresaId @param {string} opId @param {any} corpo
 */
const lerNomes = async (clienteId, empresaId, opId, corpo) => {
  const p = getPrismaClient();
  const itens = Array.isArray(corpo.itens) ? corpo.itens : [];
  const ids = (campo) => [...new Set([corpo[campo], ...itens.map((i) => i?.[campo])].filter((v) => typeof v === 'string'))];
  const motivoSaida = opId.startsWith('estoque.saida.');
  /** @type {Record<string, [string[], (lista: string[]) => Promise<any[]>, (r: any) => string, string]>} */
  const consultas = {
    produto_id: [ids('produto_id'), (lista) => p.produto.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId, id: { in: lista } }, select: { id: true, nome_produto: true } }), (r) => r.nome_produto, 'produto'],
    local_estoque_id: [ids('local_estoque_id'), (lista) => p.localEstoque.findMany({ where: { cliente_id: clienteId, id: { in: lista } }, select: { id: true, nome: true } }), (r) => r.nome, 'depósito'],
    fornecedor_id: [ids('fornecedor_id'), (lista) => p.fornecedor.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId, id: { in: lista } }, select: { id: true, nome: true } }), (r) => r.nome, 'fornecedor'],
    bem_id: [ids('bem_id'), (lista) => p.bemPatrimonial.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId, id: { in: lista } }, select: { id: true, nome: true, codigo_frota: true } }), (r) => (r.codigo_frota ? `${r.nome} (${r.codigo_frota})` : r.nome), 'máquina ou veículo'],
    tanque_id: [ids('tanque_id'), (lista) => p.tanqueBem.findMany({ where: { cliente_id: clienteId, id: { in: lista } }, select: { id: true, identificador: true } }), (r) => r.identificador, 'tanque'],
    motivo_id: [ids('motivo_id'), (lista) => (motivoSaida ? p.motivoSaidaEstoque.findMany({ where: { cliente_id: clienteId, id: { in: lista } }, select: { id: true, nome: true } }) : p.motivoEntradaEstoque.findMany({ where: { cliente_id: clienteId, id: { in: lista } }, select: { id: true, nome: true } })), (r) => r.nome, 'motivo'],
  };
  /** @type {Record<string, Map<string, string>>} */
  const nomes = {};
  await Promise.all(Object.entries(consultas).map(async ([campo, [lista, buscar, rotulo, nomeDoTipo]]) => {
    nomes[campo] = new Map();
    if (!lista.length) return;
    const achados = await buscar(lista);
    for (const r of achados) nomes[campo].set(r.id, rotulo(r));
    const faltou = lista.find((id) => !nomes[campo].has(id));
    if (faltou) throw erro(`não achei ${nomeDoTipo} com o id ${faltou} nesta fazenda; consulte antes e use o id que a consulta devolver`);
  }));
  return nomes;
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
  for (const [campo, rotulo, formatar] of CAMPOS) if (corpo[campo] !== undefined && corpo[campo] !== null) add(rotulo, formatar(corpo[campo]));
  const itens = Array.isArray(corpo.itens) ? corpo.itens : [];
  itens.forEach((i, n) => {
    const qtd = i?.quantidade ?? i?.quantidade_contada;
    const partes = [
      nome('produto_id', i?.produto_id),
      qtd !== undefined ? `${NUM(qtd)} ${UNIDADE(i?.unidade)}${i?.quantidade_contada !== undefined ? ' contados' : ''}`.trim() : null,
      i?.local_estoque_id ? `no ${nome('local_estoque_id', i.local_estoque_id)}` : null,
      i?.custo_unitario !== undefined ? `a ${MOEDA(i.custo_unitario)}` : null,
    ].filter(Boolean);
    add(itens.length > 1 ? `Item ${n + 1}` : 'Item', partes.join(' · '));
  });
  const plano = previa?.plano;
  if (plano?.estoque?.saldo_local) add('Saldo no depósito', `${NUM(plano.estoque.saldo_local)} ${UNIDADE(plano.estoque.unidade)}`);
  if (plano?.custo_total) add('Custo estimado', MOEDA(plano.custo_total));
  return linhas.slice(0, 20);
};

// ─── ferramentas ────────────────────────────────────────────────────────────

/** Tira do formato o que o sistema põe sozinho. @param {any} schema */
const semAutomaticos = (schema) => {
  if (!schema || typeof schema !== 'object') return schema ?? null;
  const props = { ...(schema.properties ?? {}) };
  delete props.empresa_id;
  delete props.operation_id;
  return { ...schema, properties: props, required: (schema.required ?? []).filter((c) => c !== 'empresa_id' && c !== 'operation_id') };
};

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
 * @typedef {(url: string, corpo: Record<string, unknown>, opcoes?: { ensaio?: boolean }) => Promise<{ statusCode: number, body: string }>} EscreverRota
 */

/**
 * @param {any} contexto
 * @param {string} empresaId empresa JÁ conferida no tenant (criarExecutor)
 * @param {EscreverRota | null | undefined} escreverRota
 */
export const criarExecutorLancamentos = (contexto, empresaId, escreverRota) => {
  /** @type {Promise<any> | null} */
  let autorizacao = null;
  const aut = () => (autorizacao ??= carregarAutorizacao(contexto));
  const schemas = new Map(DEFINICOES_LANCAMENTO.map((d) => [d.name, d.input_schema]));

  const operacaoDaPessoa = async (id) => {
    const op = LANCAVEIS.find((o) => o.id === id);
    if (!op) throw erro(`operação desconhecida: ${id}`);
    if (!operacaoPermitida(await aut(), op)) throw erro('você não tem permissão para este lançamento; ele se faz por quem tem a permissão na tela do módulo');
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
        corpo: semAutomaticos(f?.body),
        observacao: 'Decimais como texto ("12.5"). Datas como "AAAA-MM-DD". Ids de consultas. O sistema põe empresa_id e operation_id.',
      };
    },
    preparar_lancamento: async (/** @type {any} */ e) => {
      const op = await operacaoDaPessoa(e.operacao);
      if (!escreverRota) throw erro('lançamento indisponível agora');
      if (!e.corpo || typeof e.corpo !== 'object' || Array.isArray(e.corpo)) throw erro('corpo tem de ser um objeto');
      const url = urlComId(op.rota.url, e.id);
      // A empresa é sempre a do chat; o recibo é sempre novo (o que a IA mandar nesses campos é trocado).
      const corpo = { ...e.corpo, empresa_id: empresaId, [CAMPO_RECIBO]: `mak-ia-${randomUUID()}` };

      const ensaio = await escreverRota(url, corpo, { ensaio: true });
      if (ensaio.statusCode !== 200) {
        const c = corpoDe(ensaio);
        throw erro(c?.message ? `o lançamento não passou na conferência: ${c.message}` : `o lançamento não passou na conferência (${ensaio.statusCode}); veja o formato_lancamento`);
      }

      let previa = null;
      if (op.previa) {
        const opPrevia = CATALOGO.operacoes.find((o) => o.id === op.previa);
        const semRecibo = { ...corpo };
        delete semRecibo[CAMPO_RECIBO];
        const r = await escreverRota(urlComId(/** @type {any} */ (opPrevia).rota.url, e.id), semRecibo);
        previa = corpoDe(r);
        if (r.statusCode >= 400) throw erro(previa?.message ? `a prévia recusou: ${previa.message}` : `a prévia recusou (${r.statusCode})`);
        const bloqueios = Array.isArray(previa?.bloqueios) ? previa.bloqueios : [];
        if (bloqueios.length) return { preparado: false, bloqueios: bloqueios.map((b) => ({ codigo: b?.code, campo: b?.field, motivo: b?.reason })), observacao: 'A prévia bloqueou: explique à pessoa e não diga que foi lançado.' };
      }

      const nomes = await lerNomes(contexto.auth.clienteId, empresaId, op.id, corpo);
      const linhas = linhasDoCartao(corpo, nomes, previa);
      const vale = assinarVale({ c: contexto.auth.clienteId, u: contexto.auth.usuarioId, e: empresaId, op: op.id, url, corpo, exp: Date.now() + VALIDADE_VALE_MS });
      const acao = { tipo: 'lancamento', operacao: op.id, titulo: TITULOS[op.id] ?? op.descricao, resumo: String(e.resumo).slice(0, 200), linhas, vale, perigoso: op.tipo !== 'confirmacao' };
      return { preparado: true, cartao: { titulo: acao.titulo, linhas }, acao, observacao: 'O cartão com Confirmar já está na tela. NADA foi gravado ainda: diga em uma frase o que vai ser lançado e peça para a pessoa conferir e tocar em Confirmar.' };
    },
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
  if (!molde.test(vale.url) || vale.corpo?.empresa_id !== vale.e) throw valeInvalido();
  // A permissão é conferida de novo agora (pode ter mudado nos últimos minutos); a guarda da rota confere outra vez.
  if (!operacaoPermitida(await carregarAutorizacao(/** @type {any} */ (contexto)), op)) {
    throw new AppError('ACAO_NAO_PERMITIDA', 'você não tem mais permissão para este lançamento');
  }
  const r = await escreverRota(vale.url, vale.corpo);
  const corpo = corpoDe(r);
  if (r.statusCode >= 400) {
    return { lancado: false, status: r.statusCode, mensagem: corpo?.message ?? 'o sistema recusou o lançamento; nada foi gravado', code: corpo?.code ?? null };
  }
  const registro = corpo && typeof corpo === 'object' ? (corpo.item ?? corpo.entrada ?? corpo.saida ?? corpo.ajuste ?? corpo.abastecimento ?? corpo) : null;
  return {
    lancado: true,
    status: r.statusCode,
    operacao: op.id,
    operation_id: /** @type {string} */ (vale.corpo[CAMPO_RECIBO]),
    registro: registro && typeof registro === 'object' ? { id: registro.id ?? null, numero: registro.numero ?? null } : null,
  };
};
