/**
 * MAK Studio — constantes do contrato. Mudar um valor daqui muda o que já está gravado: só acrescentar.
 */

/** Formato do documento de definição. Sobe só com migração de formato escrita. */
export const FORMATO_DEFINICAO = 1;

export const SITUACOES_DA_DEFINICAO = Object.freeze(['rascunho', 'publicado', 'desativado', 'arquivado']);
export const AMBIENTES = Object.freeze(['teste', 'real']);
export const SITUACOES_DO_REGISTRO = Object.freeze(['aberto', 'aguardando_aprovacao', 'recusado', 'confirmado', 'cancelado']);

/** Ações que se concedem por módulo (na linha `studio:<id>` da permissão da pessoa). */
export const ACOES_DO_MODULO = Object.freeze([
  'visualizar', 'novo', 'editar', 'excluir', 'confirmar', 'cancelar', 'aprovar', 'exportar', 'importar',
]);
/** Ações de quem monta os módulos (na linha `mak-studio`). */
export const ACOES_DO_CONSTRUTOR = Object.freeze(['visualizar', 'configurar', 'publicar']);

export const LIMITES = Object.freeze({
  campos: 80,
  camposNaLinha: 20,
  linhas: 200,
  opcoes: 200,
  indexados: 16,
  camposNoTitulo: 4,
  integracoes: 10,
  regras: 40,
  passagens: 60,
  itensDoAplicativo: 30,
  nome: 80,
  rotulo: 80,
  descricao: 500,
  ajuda: 300,
  textoCurto: 255,
  textoLongo: 4000,
  profundidadeDaRegra: 8,
  arquivosPorCampo: 6,
  bytesPorArquivo: 700 * 1024,
  /** O documento não se reduz como a foto: 2,5 MB viram 3,4 MB no caminho, e ainda cabem num envio com o resto do registro. */
  bytesPorDocumento: 2560 * 1024,
  /** Os arquivos de um envio, somados: o servidor aceita pedidos de até 4,5 MB, e o arquivo cresce um terço no caminho. */
  bytesPorEnvio: 2800 * 1024,
  letrasDoDocumento: 400 * 1000,
  versoesNaLista: 200,
  testadores: 200,
  filtros: 12,
  valoresNoFiltro: 50,
  registrosPorPagina: 200,
  opcoesDoCadastro: 2000,
  registrosNoAparelho: 5000,
  letrasDoComentario: 2000,
  marcadosNoComentario: 20,
  visoesPorPessoa: 30,
  nomeDaVisao: 60,
  valoresNaVisao: 500,
  letrasDaVisao: 30 * 1000,
});

/** Id técnico: nasce uma vez e nunca muda. O nome que a pessoa vê é outro campo. */
export const PADRAO_ID = /^[a-z][a-z0-9_]{1,47}$/;

/** Nomes que confundiriam o tenant, o protótipo do objeto ou a limpeza de segredos da auditoria. */
const RESERVADOS = new Set([
  'cliente', 'cliente_id', 'empresa_id', 'usuario_id', 'constructor', 'prototype', 'tostring', 'valueof',
  'senha', 'password', 'token', 'segredo', 'secret', 'cookie', 'hash', 'credencial', 'authorization', 'apikey',
]);

/** @param {unknown} id */
export const idValido = (id) =>
  typeof id === 'string' && PADRAO_ID.test(id) && !RESERVADOS.has(id) &&
  ![...RESERVADOS].some((r) => id.endsWith(`_${r}`) && r !== 'cliente');

/** @param {unknown} texto texto sem acento, minúsculo, com um espaço só: para busca e para gerar id */
export const semAcento = (texto) =>
  String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Id novo a partir do nome que a pessoa deu, sem repetir os que já existem (inclusive os aposentados).
 * @param {string} rotulo @param {Iterable<string>} usados @param {string} [prefixo]
 */
export const novoIdDe = (rotulo, usados, prefixo = 'c') => {
  const ocupados = new Set(usados);
  const corpo = semAcento(rotulo).replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 36) || 'item';
  let id = `${prefixo}_${corpo}`;
  if (!idValido(id)) id = `${prefixo}_${corpo}_x`;
  for (let n = 2; ocupados.has(id); n += 1) id = `${prefixo}_${corpo}_${n}`;
  return id;
};

/** @param {unknown} v @returns {v is Record<string, any>} */
export const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Texto sem caractere de controle (fora quebra de linha e tabulação). @param {string} v */
export const textoLimpo = (v) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(v) && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(v);

/** Os primeiros `max` caracteres, sem partir um emoji ao meio: o banco recusa a metade. @param {string} v @param {number} max */
export const cortar = (v, max) => v.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');

/**
 * Texto igual para conteúdo igual, em qualquer ordem de chave: o banco guarda o JSON com as chaves reordenadas.
 * @param {any} v @returns {string}
 */
export const textoEstavel = (v) => (Array.isArray(v) ? `[${v.map(textoEstavel).join(',')}]`
  : ehObjeto(v) ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${textoEstavel(v[k])}`).join(',')}}` : JSON.stringify(v ?? null));
/** @param {any} a @param {any} b */
export const iguais = (a, b) => textoEstavel(a) === textoEstavel(b);

/** Trava um documento inteiro: modelo e exemplo se copiam, nunca se mudam. @template T @param {T} v @returns {T} */
export const congelar = (v) => {
  if (v !== null && typeof v === 'object') { Object.values(v).forEach(congelar); Object.freeze(v); }
  return v;
};
