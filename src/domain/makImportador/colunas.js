/**
 * Qual coluna é qual campo (D-PROD-739): o rascunho da tela, a partir do que o servidor sugere, e o que ainda falta. Nada daqui
 * grava; quem confirma é o servidor, em `conferirPlanilha`.
 *
 * @typedef {{ campo: string, formato: string|null }} Ligada
 * @typedef {{ aba: number, cabecalho: number, colunas: Record<number, Ligada>, padroes: Record<string, string>, parecidas: boolean, atualizar: boolean }} Rascunho
 *   `colunas`: pela posição na planilha, só as que entram; `padroes`: o valor igual para todas as linhas, por campo (vazio enquanto a pessoa não escolhe);
 *   `atualizar`: a linha de quem já está no cadastro muda o que está lá
 */
import { acharModelo } from '../../../compartilhado/plataforma/importador/reconhecer.js';
import { chaveDoTexto } from '../../../compartilhado/plataforma/importador/celulas.js';
import { converterPadrao } from '../../../compartilhado/plataforma/importador/valores.js';
import { semFormula } from '../../../compartilhado/plataforma/relatorios/csv.js';
import { motivoDaLinha } from './palavras';
import { paraTextoDeEdicao } from '@/lib/dinheiroDecimal';
import { t } from '@/lib/i18n';
import { diaNaTela } from '@/lib/regional/formato';

const DE_NUMERO = Object.freeze(['inteiro', 'decimal', 'dinheiro']);
/** O que a coluna precisa provar para este campo. @param {any} campo @returns {'data'|'numero'|null} */
const leituraDo = (campo) => (campo?.tipo === 'data' || campo?.tipo === 'data_hora' ? 'data' : DE_NUMERO.includes(campo?.tipo) ? 'numero' : null);
/**
 * O jeito de ler que veio de um modelo só vale onde esta planilha não prova o dela: a coluna pode ter chegado escrita de outro jeito.
 * @param {any[]} lista @param {any} destino @param {any[]} colunas as da planilha @returns {Record<number, Ligada>}
 */
const ligadas = (lista, destino, colunas) => Object.fromEntries(lista.map((c) => {
  const leitura = leituraDo(destino.campos.find((/** @type {any} */ x) => x.id === c.campo));
  const provado = leitura && colunas.find((x) => x.coluna === c.coluna)?.[leitura]?.situacao === 'certo';
  return [c.coluna, { campo: c.campo, formato: provado ? null : c.formato ?? null }];
}));

// ── O valor igual para todas as linhas ──
// Fica guardado de um jeito que o servidor lê sem dúvida: dia AAAA-MM-DD e número com vírgula nas casas e sem milhar.

const NUMERO_GUARDADO = /^\d+(,\d+)?$/;
/** @param {string} canonico "1500.5" */
export const numeroParaGuardar = (canonico) => canonico.replace('.', ',');
/** O número guardado, como a fazenda escreve; o que não é número volta igual. @param {string} valor */
export const numeroEscrito = (valor) => (NUMERO_GUARDADO.test(valor) ? paraTextoDeEdicao(valor.replace(',', '.'), undefined, { casasMin: 0, casasMax: 4 }) : valor);
/** O valor como a pessoa lê. @param {any} campo @param {string} valor */
const valorEscrito = (campo, valor) => {
  if (leituraDo(campo) === 'numero') return numeroEscrito(valor);
  const m = leituraDo(campo) === 'data' ? /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?$/.exec(valor) : null;
  return m ? [diaNaTela(m[1]), m[2]].filter(Boolean).join(' ') : valor;
};
/** O que veio guardado ("05/12/2026", "1.500,50", "kg"), do jeito que o campo da tela mostra. @param {any} campo @param {string} texto @returns {string} */
const valorGuardado = (campo, texto) => {
  if (campo?.tipo === 'opcao') return (campo.opcoes ?? []).find((/** @type {string} */ o) => o === texto) ?? (campo.opcoes ?? []).find((/** @type {string} */ o) => chaveDoTexto(o) === chaveDoTexto(texto)) ?? texto;
  if (!['booleano', 'hora'].includes(campo?.tipo) && !leituraDo(campo)) return texto;
  const { valor, erro } = converterPadrao(campo, texto, {});
  if (erro || valor === null) return texto;
  if (campo.tipo === 'booleano') return valor ? 'Sim' : 'Não';
  return leituraDo(campo) === 'numero' ? numeroParaGuardar(valor) : valor;
};
/** @param {Record<string, string>|undefined} padroes @param {any} destino */
const valoresGuardados = (padroes, destino) => Object.fromEntries(Object.entries(padroes ?? {}).map(([id, v]) => [id, valorGuardado(destino.campos.find((/** @type {any} */ c) => c.id === id), v)]));

/** Obrigatório sem coluna já aparece com o lugar do valor igual para todas. @param {Rascunho} r @param {any} destino @returns {Rascunho} */
const comOsObrigatorios = (r, destino) => {
  if (r.atualizar) return r;
  const usados = new Set(Object.values(r.colunas).map((c) => c.campo));
  const faltam = destino.campos.filter((/** @type {any} */ c) => c.obrigatorio && !usados.has(c.id) && !(c.id in r.padroes));
  return faltam.length ? { ...r, padroes: { ...r.padroes, ...Object.fromEntries(faltam.map((/** @type {any} */ c) => [c.id, ''])) } } : r;
};

/** De onde a pessoa começa: o que ela já confirmou, o modelo que serve nesta planilha ou a sugestão. @param {any} sugestao @param {any} importacao @returns {Rascunho} */
export const rascunhoDa = (sugestao, importacao) => {
  const { aba, cabecalho, colunas, modelo, destino } = sugestao;
  const confirmada = importacao.aba === aba && importacao.cabecalho === cabecalho ? importacao.correspondencia : null;
  const de = confirmada ?? modelo ?? { colunas: colunas.filter((/** @type {any} */ c) => c.sugestao.campo).map((/** @type {any} */ c) => ({ coluna: c.coluna, campo: c.sugestao.campo })) };
  return comOsObrigatorios({ aba, cabecalho, colunas: ligadas(de.colunas, destino, colunas), padroes: valoresGuardados(de.padroes, destino), parecidas: confirmada?.gravar_parecidas === true, atualizar: confirmada?.atualizar === true }, destino);
};

/**
 * O que fazer com quem já está no cadastro. Para mudar, o obrigatório que a planilha não traz deixa de ser pedido: só faz falta a quem é novo, e
 * a conferência diz. @param {Rascunho} r @param {boolean} atualizar @param {any} destino @returns {Rascunho}
 */
export const comOsQueExistem = (r, atualizar, destino) => comOsObrigatorios({ ...r, atualizar, ...(atualizar ? { parecidas: false, padroes: Object.fromEntries(Object.entries(r.padroes).filter(([, v]) => v.trim())) } : {}) }, destino);

/** Outra pessoa pediu para mudar quem já existe, e esta não pode editar o cadastro. @param {Rascunho|null} r @param {any} destino */
export const naoPodeMudar = (r, destino) => Boolean(r?.atualizar && !destino.muda);

/** Liga a coluna ao campo, ou deixa de trazer. O campo sai de onde estava: cada um vem de um lugar só. @param {Rascunho} r @param {number} coluna @param {string} campo vazio = não trazer @returns {Rascunho} */
export const ligar = (r, coluna, campo) => {
  const colunas = Object.fromEntries(Object.entries(r.colunas).filter(([n, c]) => Number(n) !== coluna && c.campo !== campo));
  if (!campo) return { ...r, colunas };
  const { [campo]: _sai, ...padroes } = r.padroes;
  return { ...r, colunas: { ...colunas, [coluna]: { campo, formato: null } }, padroes };
};
/** @param {Rascunho} r @param {number} coluna @param {string} formato @returns {Rascunho} */
export const lerComo = (r, coluna, formato) => ({ ...r, colunas: { ...r.colunas, [coluna]: { ...r.colunas[coluna], formato } } });
/** @param {Rascunho} r @param {string} campo @param {string|null} valor nulo tira @returns {Rascunho} */
export const igualParaTodas = (r, campo, valor) => {
  const { [campo]: _sai, ...padroes } = r.padroes;
  return { ...r, padroes: valor === null ? padroes : { ...r.padroes, [campo]: valor } };
};

/** A escolha de como ler que a coluna pede: `null` se o conteúdo já prova. @param {any} coluna a do servidor @param {any} campo @returns {'data'|'numero'|null} */
export const duvidaDaColuna = (coluna, campo) => {
  const tipo = leituraDo(campo);
  return tipo && ['ambiguo', 'misturado'].includes(coluna[tipo]?.situacao) ? tipo : null;
};

/** O tipo do campo da tela para o valor igual para todas. @param {string} tipo @returns {string} */
export const tipoDoCampoNaTela = (tipo) => ({ data: 'date', data_hora: 'datetime-local', hora: 'time' })[tipo] ?? 'text';
/** @param {string[][]} linhas @param {string} separador */
const emCsv = (linhas, separador) => `\ufeff${linhas.map((l) => l.map((v) => (/["\r\n]/.test(v) || v.includes(separador) ? `"${v.replaceAll('"', '""')}"` : v)).join(separador)).join('\r\n')}\r\n`;
/**
 * Uma planilha vazia com os títulos certos, para preencher e enviar de volta. @param {any} destino @param {string} separador @returns {string}
 */
export const planilhaModelo = (destino, separador) => emCsv([destino.campos.map((/** @type {any} */ c) => c.nome)], separador);

const SO_NUMERO = /^[-+]?[\d.,\s]+%?$/;
/** Texto que a planilha leria como conta sai com apóstrofo na frente; número com sinal continua número. @param {string} v */
const semConta = (v) => (SO_NUMERO.test(v) ? v : semFormula(v));
/** O que o importador lê de dois jeitos: "1.234" é mil e tantos ou um e pouco. */
const DOIS_JEITOS = /^-?[1-9]\d{0,2}[.,]\d{3}$/;
/** O código que a planilha trocaria por um número: perde o zero da frente, ou os algarismos depois do décimo quinto. */
const CODIGO_DE_NUMEROS = /^(?:0\d+|\d{16,})$/;
/** Número de verdade, com o decimal de quem baixa; em dúvida, um zero a mais no fim decide. @param {string} v @param {string} decimal */
const numeroSemDuvida = (v, decimal) => { const [n, sinal] = v.endsWith('%') ? [v.slice(0, -1).replace('.', decimal), '%'] : [v.replace('.', decimal), '']; return `${DOIS_JEITOS.test(n) ? `${n}0` : n}${sinal}`; };
/**
 * As linhas que ficaram de fora, com os títulos da planilha enviada e o motivo na última coluna: corrige e envia de novo, porque a
 * coluna do motivo não se liga a nenhum campo. O número volta igual só onde a coluna entra em campo de número: um código fica como veio.
 * @param {any} sugestao @param {any[]} linhas @param {string} separador @param {ReturnType<typeof oQueEntra>} [entra] @returns {string}
 */
export const planilhaDeFora = (sugestao, linhas, separador, entra = []) => {
  const deNumero = new Set(entra.filter((e) => leituraDo(e.campo) === 'numero').map((e) => e.coluna));
  const celula = (/** @type {any} */ l, /** @type {number} */ n) => (deNumero.has(n) && l.numeros?.includes(n) ? numeroSemDuvida(l.celulas[n], separador === ';' ? ',' : '.') : l.celulas[n] ?? '');
  const codigo = (/** @type {any} */ l, /** @type {number} */ n) => { const v = celula(l, n); return !deNumero.has(n) && CODIGO_DE_NUMEROS.test(v) ? `="${v}"` : semConta(v); };
  return emCsv([
    [...sugestao.colunas.map(tituloDaColuna), t('importer.oQueCorrigir', 'O que corrigir')].map(semConta),
    ...linhas.map((l) => [...sugestao.colunas.map((/** @type {any} */ c) => codigo(l, c.coluna)), semConta(motivoDaLinha(l))]),
  ], separador);
};

/** Os modelos que servem nesta planilha, com as colunas já achadas. @param {any[]} modelos @param {any} sugestao @returns {any[]} */
export const modelosQueServem = (modelos, sugestao) => modelos.map((m) => acharModelo([m], sugestao.colunas, sugestao.destino)).filter(Boolean);
/** @param {Rascunho} r @param {any} modelo @param {any} destino @param {any[]} [colunas] as da planilha @returns {Rascunho} */
export const comModelo = (r, modelo, destino, colunas = []) => comOsObrigatorios({ ...r, colunas: ligadas(modelo.colunas, destino, colunas), padroes: valoresGuardados(modelo.padroes, destino) }, destino);

/** @param {{ titulo: string, coluna: number }} c */
export const tituloDaColuna = (c) => c.titulo || t('importer.colunaSemTitulo', 'Coluna {{numero}}', { numero: c.coluna + 1 });
/** O que ainda falta para conferir, antes de perguntar ao servidor. @param {Rascunho} r @param {any} sugestao @returns {{ semColuna: string[], comoLer: string[], quemE?: string[], quemETodas?: string[] }} os nomes dos campos e os títulos das colunas; `quemE`: falta uma destas para achar quem já existe; `quemETodas`: faltam todas estas */
export const oQueFalta = (r, sugestao) => {
  const { campos } = sugestao.destino;
  const usados = new Set(Object.values(r.colunas).map((c) => c.campo));
  const identifica = r.atualizar ? sugestao.destino.muda?.identifica ?? [] : [];
  const todas = r.atualizar && sugestao.destino.muda?.todas === true;
  const nomeDo = (/** @type {string} */ id) => campos.find((/** @type {any} */ c) => c.id === id)?.nome ?? id;
  return {
    ...(todas ? { quemETodas: identifica.filter((/** @type {string} */ id) => !usados.has(id)).map(nomeDo) } : identifica.length && !identifica.some((/** @type {string} */ id) => usados.has(id)) ? { quemE: identifica.map(nomeDo) } : {}),
    semColuna: r.atualizar ? [] : campos.filter((/** @type {any} */ c) => c.obrigatorio && !usados.has(c.id) && !r.padroes[c.id]?.trim()).map((/** @type {any} */ c) => c.nome),
    comoLer: sugestao.colunas.filter((/** @type {any} */ c) => { const l = r.colunas[c.coluna]; return l && !l.formato && duvidaDaColuna(c, campos.find((/** @type {any} */ x) => x.id === l.campo)); }).map(tituloDaColuna),
  };
};
/** O que o servidor recusaria ou deixaria de fora sem dizer. @param {Rascunho} r @param {any} sugestao @returns {{ emBranco: string[], nenhumaColuna: boolean }} `emBranco`: campos que a pessoa pôs para receber um valor e deixou vazios */
export const oQueFaltaDosValores = (r, sugestao) => ({
  emBranco: sugestao.destino.campos.filter((/** @type {any} */ c) => !c.obrigatorio && c.id in r.padroes && !r.padroes[c.id].trim()).map((/** @type {any} */ c) => c.nome),
  nenhumaColuna: !Object.keys(r.colunas).length,
});

/** @param {Rascunho} r o que vai para o servidor */
export const paraConferir = (r) => ({
  aba: r.aba, cabecalho: r.cabecalho, gravar_parecidas: r.parecidas, ...(r.atualizar ? { atualizar: true } : {}),
  colunas: Object.entries(r.colunas).map(([coluna, c]) => ({ coluna: Number(coluna), campo: c.campo, ...(c.formato ? { formato: c.formato } : {}) })),
  padroes: Object.fromEntries(Object.entries(r.padroes).filter(([, v]) => v.trim())),
});

/** Os campos que entram, na ordem do cadastro, com a coluna de cada um. @param {Rascunho} r @param {any} destino @returns {Array<{ campo: any, coluna: number|null, igual: string }>} `igual`: como a pessoa lê */
export const oQueEntra = (r, destino) => {
  const onde = new Map(Object.entries(r.colunas).map(([n, c]) => [c.campo, Number(n)]));
  return destino.campos.filter((/** @type {any} */ c) => onde.has(c.id) || r.padroes[c.id]?.trim()).map((/** @type {any} */ campo) => ({ campo, coluna: onde.get(campo.id) ?? null, igual: valorEscrito(campo, r.padroes[campo.id] ?? '') }));
};
/** O campo que dá nome à linha: o primeiro texto obrigatório. @param {ReturnType<typeof oQueEntra>} entra */
export const campoDoNome = (entra) => entra.find((e) => e.campo.obrigatorio && e.campo.tipo === 'texto' && e.coluna !== null) ?? entra.find((e) => e.coluna !== null) ?? null;
/** O valor igual para todas é só de quem é novo: na linha que muda quem já existe, ele não entra. @param {{ coluna: number|null, igual: string }|null} e @param {{ celulas: string[], muda?: string }} linha */
export const valorDaCelula = (e, { celulas, muda }) => (e ? (e.coluna !== null && celulas[e.coluna]) || (muda ? '' : e.igual) : '');
