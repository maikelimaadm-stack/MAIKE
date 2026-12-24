/**
 * Importador — a correspondência confirmada pela pessoa e a conferência de cada linha: pronta, repetida ou com erro.
 * Não grava e não consulta: as listas, o que já existe e a conferência da rota chegam prontos.
 */
import { chaveDoTexto, cortar, pareceDeGente, semSujeira, semValor } from './celulas.js';
import { FORMATOS_DE_DATA, FORMATOS_DE_NUMERO, converter, converterPadrao, pistaDoNumero, vaziaPara } from './valores.js';

/** @typedef {import('./reconhecer.js').Campo} Campo @typedef {import('./reconhecer.js').ColunaVista} ColunaVista @typedef {import('./xlsx.js').LinhaLida} LinhaLida */
/** @typedef {{ codigo: string, mensagem: string, campo?: string|null, coluna?: number|null }} Motivo */
/**
 * `igual`: o sistema recusaria, ou é a mesma coisa; `parecida`: a pessoa pode mandar gravar. `nome` completa a frase "mesmo
 * CPF da linha 12". `distingue`: os sinais de cada lado, por nome (`{ placa, chassi }`); o nome igual só não é repetição se os
 * dois lados têm o MESMO sinal e ele difere. Um com placa e o outro com chassi podem ser a mesma máquina.
 * @typedef {Record<string, string>|null} Sinais
 * @typedef {{ chave: string, nome: string, forca: 'igual'|'parecida', distingue?: Sinais, ja_existe?: string }} ChaveDaLinha `ja_existe`: só se compara com o que já está no sistema, com esta frase
 * @typedef {{ rotulo: string, id?: string, distingue?: Sinais }} JaExiste
 */
/**
 * @typedef {{ id: string, nome: string, campos: readonly Campo[], um_destes?: ReadonlyArray<{ campos: readonly string[], mensagem: string }>,
 *   junta?: Junta,
 *   montar: (valores: Record<string, any>, contexto: any, dePadrao?: ReadonlySet<string>) => { corpo: Record<string, any>, pular?: string, erros?: Array<{ campo?: string|null, codigo?: string, mensagem: string }>, avisos?: string[] },
 *   mudar?: { identifica: readonly string[], todas?: boolean, montar: (valores: Record<string, any>, contexto: any) => { corpo: Record<string, any>, erros?: Array<{ campo?: string|null, codigo?: string, mensagem: string }>, avisos?: string[] },
 *     conferir?: (corpo: Record<string, any>, alvo: string, contexto: any, existentes: Map<string, JaExiste[]>) => { erros?: Array<{ campo?: string|null, codigo?: string, mensagem: string }>, avisos?: string[] } },
 *   chaves: (corpo: Record<string, any>, valores?: Record<string, any>) => ChaveDaLinha[] }} DestinoDaConferencia `mudar`: como a linha muda um cadastro que já existe, só com o que a planilha traz; `todas`: só o conjunto das colunas diz qual é; `conferir`: o que se diz depois de achar qual é
 * @typedef {{ colunas: Array<{ coluna: number, campo: string, formato?: string|null }>, padroes?: Record<string, string>, gravar_parecidas?: boolean, atualizar?: boolean }} Correspondencia
 */

const FORMATOS = Object.freeze({ data: FORMATOS_DE_DATA, data_hora: FORMATOS_DE_DATA, inteiro: FORMATOS_DE_NUMERO, decimal: FORMATOS_DE_NUMERO, dinheiro: FORMATOS_DE_NUMERO });
const DE_DATA = ['data', 'data_hora'];
const NAO_CADASTRADOS = 50;
/** No lugar do nome que parece documento, telefone ou e-mail: o resumo fica guardado, e a linha já diz onde está. */
const ESCONDIDO = '(documento ou contato: veja nas linhas)';
/** Como cada escrita se diz para a pessoa. */
const ESCRITAS = Object.freeze({ dma: 'a data começa pelo dia', mda: 'a data começa pelo mês', virgula: 'a vírgula separa as casas', ponto: 'o ponto separa as casas' });

/**
 * Confere a correspondência e devolve a que vale, com a escrita de cada coluna decidida pelo conteúdo quando ele prova.
 * Quando não prova, é problema: a pessoa escolhe.
 * @param {Correspondencia} pedida @param {{ destino: DestinoDaConferencia, colunas: readonly ColunaVista[], contexto: import('./valores.js').ContextoDaConversao }} o
 * @returns {{ problemas: Motivo[], mapa: Correspondencia }}
 */
export const conferirCorrespondencia = (pedida, { destino, colunas, contexto }) => {
  /** @type {Motivo[]} */
  const problemas = [];
  const campos = new Map(destino.campos.map((c) => [c.id, c]));
  const vistas = new Map(colunas.map((c) => [c.coluna, c]));
  const usados = { campo: new Set(), coluna: new Set() };
  const mapa = [];
  for (const m of pedida.colunas) {
    const campo = campos.get(m.campo);
    const coluna = vistas.get(m.coluna);
    const falha = (/** @type {string} */ codigo, /** @type {string} */ mensagem) => { problemas.push({ codigo, mensagem, campo: m.campo, coluna: m.coluna }); };
    if (!campo) { falha('CAMPO_DESCONHECIDO', 'este campo não existe neste cadastro'); continue; }
    if (!coluna) { falha('COLUNA_DESCONHECIDA', 'esta coluna não existe na planilha'); continue; }
    if (usados.campo.has(m.campo)) { falha('CAMPO_REPETIDO', `mais de uma coluna foi ligada a "${campo.nome}"`); continue; }
    if (usados.coluna.has(m.coluna)) { falha('COLUNA_REPETIDA', 'a mesma coluna foi ligada a dois campos'); continue; }
    usados.campo.add(m.campo);
    usados.coluna.add(m.coluna);
    const aceitos = Object.hasOwn(FORMATOS, campo.tipo) ? FORMATOS[/** @type {keyof typeof FORMATOS} */ (campo.tipo)] : null;
    if (m.formato && !aceitos?.includes(m.formato)) { falha('FORMATO_INVALIDO', 'este formato não serve para o campo'); continue; }
    const visto = aceitos ? (DE_DATA.includes(campo.tipo) ? coluna.data : coluna.numero) : null;
    // Escolha contra o que a coluna prova (a de um modelo salvo, quase sempre) trocaria dia e mês sem ninguém ver.
    if (m.formato && visto?.situacao === 'certo' && visto.formato !== m.formato) {
      falha('FORMATO_CONTRARIO', `o conteúdo da coluna mostra que ${ESCRITAS[/** @type {keyof typeof ESCRITAS} */ (visto.formato)]}, e a escolha diz que ${ESCRITAS[/** @type {keyof typeof ESCRITAS} */ (m.formato)]}; troque a escolha ou corrija a planilha`);
      continue;
    }
    const formato = m.formato ?? visto?.formato ?? null;
    if (aceitos && !formato && (visto?.situacao === 'ambiguo' || visto?.situacao === 'misturado')) {
      const duvida = DE_DATA.includes(campo.tipo) ? 'a data começa pelo dia ou pelo mês' : 'a vírgula separa as casas ou o milhar';
      if (visto.trocadas) falha('FORMATO_MISTURADO', `a coluna mistura textos com datas de verdade, e nas datas de verdade (${visto.trocadas}) o dia e o mês podem ter sido trocados quando o arquivo foi aberto; confira na planilha e escolha se ${duvida}`);
      else falha(visto.situacao === 'ambiguo' ? 'FORMATO_AMBIGUO' : 'FORMATO_MISTURADO', visto.situacao === 'ambiguo' ? `não dá para saber se ${duvida}; escolha` : `a coluna mistura as duas escritas; escolha se ${duvida}, e as linhas da outra viram erro`);
    }
    mapa.push({ coluna: m.coluna, campo: m.campo, formato });
  }
  /** @type {Record<string, string>} */
  const padroes = {};
  for (const [id, escrito] of Object.entries(pedida.padroes ?? {})) {
    const texto = semSujeira(escrito).trim();
    const campo = campos.get(id);
    if (!campo) { problemas.push({ codigo: 'CAMPO_DESCONHECIDO', mensagem: 'este campo não existe neste cadastro', campo: id }); continue; }
    if (!texto) continue;
    const r = converterPadrao(campo, texto, contexto);
    if (r.erro) problemas.push({ codigo: r.erro.codigo, mensagem: `valor para todas as linhas: ${r.erro.mensagem}`, campo: id });
    padroes[id] = texto;
  }
  const tem = (/** @type {string} */ id) => usados.campo.has(id) || Object.hasOwn(padroes, id);
  const atualizar = pedida.atualizar === true;
  if (atualizar) {
    // Quem já existe só muda no que a planilha traz: o obrigatório que falta impede a linha nova, na conferência, e não a planilha.
    const identifica = destino.mudar?.identifica ?? [];
    if (!identifica.length) problemas.push({ codigo: 'NAO_ATUALIZA', mensagem: 'este cadastro não aceita mudar os que já existem pela planilha' });
    else if (destino.mudar?.todas) for (const id of identifica.filter((x) => !usados.campo.has(x))) problemas.push({ codigo: 'CAMPO_OBRIGATORIO', mensagem: `para achar os que já existem, falta dizer qual coluna é "${campos.get(id)?.nome ?? id}"`, campo: id });
    else if (!identifica.some((id) => usados.campo.has(id))) problemas.push({ codigo: 'CAMPO_OBRIGATORIO', mensagem: `para achar os que já existem, falta dizer qual coluna é ${identifica.map((id) => `"${campos.get(id)?.nome ?? id}"`).join(' ou ')}`, campo: identifica[0] });
  }
  if (!atualizar) for (const c of destino.campos) if (c.obrigatorio && !tem(c.id)) problemas.push({ codigo: 'CAMPO_OBRIGATORIO', mensagem: `falta dizer qual coluna é "${c.nome}", ou um valor para todas as linhas`, campo: c.id });
  if (!atualizar) for (const g of destino.um_destes ?? []) if (!g.campos.some(tem)) problemas.push({ codigo: 'CAMPO_OBRIGATORIO', mensagem: g.mensagem, campo: g.campos[0] });
  return { problemas, mapa: { colunas: mapa, padroes, gravar_parecidas: pedida.gravar_parecidas === true, ...(atualizar ? { atualizar } : {}) } };
};

/** "Total", "Total geral da fazenda", "Total (ha)", "Área total": pela `chaveDoTexto`. "Total Flex" é nome de produto. */
const DE_TOTAL = /^(?:(?:sub ?)?tota(?:l|is)(?: gera(?:l|is)| general)?(?: (?:d[aeo]s?|em|por|r|us|ha|hectares|kg|l|litros|un)(?: .*)?)?|(?:area|quantidade|qtde?|valor|custo) total|soma|somatori[oa]|grand total)$/;
const DE_RODAPE = /^(?:(?:emitid|gerad|impress|exportad|atualizad|elaborad|preenchid|conferid|revisad)[oa] (?:em|por|pel[oa]|[aà]s)\b|fonte ?:|p[aá]g(?:ina|\.) ?\d|relat[oó]rio (?:de|do|da|gerado|emitido)\b|observa[cç][aã]o ?:|obs\.? ?:|(?:respons[aá]vel|data|legenda|nota) ?:|\*)/i;
/** @typedef {{ campo: string, quem: string, maximo: number, chave: (corpo: any) => string, corpo: (corpos: any[]) => any, impede?: (corpos: any[]) => string|null }} Junta */
/**
 * As linhas que entram juntas valem juntas: uma com erro segura as outras, senão o resto do grupo não caberia mais depois.
 * @param {readonly LinhaConferida[]} linhas @param {Junta|undefined} junta
 */
export const acertarGrupos = (linhas, junta) => {
  if (!junta) return;
  /** @type {Map<string, LinhaConferida[]>} */
  const grupos = new Map();
  const repetida = (/** @type {LinhaConferida} */ l) => l.situacao === 'DUPLICADA' && l.motivos.some((m) => m.codigo === 'REPETIDA_NO_ARQUIVO');
  for (const l of linhas) if (l.grupo && (l.situacao === 'PRONTA' || l.situacao === 'ERRO' || repetida(l))) grupos.set(l.grupo, [...(grupos.get(l.grupo) ?? []), l]);
  const segurar = (/** @type {LinhaConferida[]} */ quais, /** @type {string} */ mensagem) => { for (const l of quais) { l.situacao = 'ERRO'; l.corpo = null; l.motivos.push({ codigo: 'GRUPO_COM_ERRO', mensagem }); } };
  for (const g of grupos.values()) {
    const prontas = g.filter((l) => l.situacao === 'PRONTA');
    if (!prontas.length) continue;
    const errada = g.find((l) => l.situacao !== 'PRONTA');
    const impede = errada ? null : prontas.length > junta.maximo ? `passa de ${junta.maximo} linhas ${junta.quem}` : junta.impede?.(prontas.map((l) => l.corpo));
    if (errada) segurar(prontas, `a linha ${errada.numero}, ${junta.quem}, ${repetida(errada) ? 'está repetida' : 'tem erro'}, e elas entram juntas`);
    else if (impede) segurar(prontas, impede);
  }
};
const DE_NUMERO = new Set(['inteiro', 'decimal', 'dinheiro']);
/**
 * "Total" na frente e só números no resto: a conta do fim da planilha, e não um cadastro. Número em coluna que não se soma
 * (telefone, documento, código) é de alguém que se chama Total. @param {LinhaLida['celulas']} celulas @param {ReadonlySet<number>} sem_soma
 */
const ehTotal = (celulas, sem_soma) => {
  if (celulas.some((c, i) => !semValor(c) && sem_soma.has(i) && !(typeof c === 'string' && DE_TOTAL.test(chaveDoTexto(c))))) return false;
  const [primeira, ...resto] = celulas.filter((c) => !semValor(c));
  return typeof primeira === 'string' && primeira.length <= 40 && DE_TOTAL.test(chaveDoTexto(primeira)) && resto.length > 0 && resto.every((c) => (typeof c === 'string' ? pistaDoNumero(c) !== null : Boolean(c && ('n' in c || 'e' in c))));
};
/** Só números, sem nada que diga de quem são: a fórmula puxada além dos dados, ou a soma no pé sem a palavra "Total". @param {LinhaLida['celulas']} celulas */
const soNumeros = (celulas) => celulas.every((c) => semValor(c) || (typeof c === 'string' ? pistaDoNumero(c) !== null : Boolean(c && ('n' in c || 'e' in c))));
/** Uma célula só, depois da última linha com dados. Numa planilha de uma coluna, toda linha é assim, e não se sabe. @param {LinhaLida['celulas']} celulas */
const ehRodape = (celulas) => { const cheias = celulas.filter((c) => !semValor(c)); return cheias.length === 1 && typeof cheias[0] === 'string' && (DE_RODAPE.test(cheias[0]) || DE_TOTAL.test(chaveDoTexto(cortar(cheias[0], 40)))); };

/**
 * @typedef {{ numero: number, situacao: 'PRONTA'|'DUPLICADA'|'ERRO'|'PULADA', corpo: Record<string, any>|null, motivos: Motivo[], avisos: Motivo[], chaves: ChaveDaLinha[], alvo: string|null, grupo?: string|null }} LinhaConferida `alvo`: o cadastro que esta linha muda, quando não é novo; `grupo`: as linhas com o mesmo entram juntas
 */

/**
 * @param {{ linhas: readonly LinhaLida[], cabecalho: number, mapa: Correspondencia, destino: DestinoDaConferencia,
 *   contexto: import('./valores.js').ContextoDaConversao & Record<string, any>, existentes: Map<string, JaExiste[]>, validar: (corpo: Record<string, any>, mudar?: boolean) => Array<{ campo?: string|null, mensagem: string }>,
 *   escolhidos?: ReadonlyMap<number, string|null>|null }} p `escolhidos`: o cadastro que cada linha já tinha achado, para conferir de novo sem procurar
 * @returns {{ linhas: LinhaConferida[], nao_cadastrados: Array<{ campo: string, valor: string, linhas: number }> }}
 */
export const conferirLinhas = ({ linhas, cabecalho, mapa, destino, contexto, existentes, validar, escolhidos = null }) => {
  const colunaDe = new Map(mapa.colunas.map((m) => [m.campo, m]));
  const usados = destino.campos.filter((c) => colunaDe.has(c.id) || Object.hasOwn(mapa.padroes ?? {}, c.id));
  const titulos = linhas.find((l) => l.numero === cabecalho)?.celulas.map((c) => (typeof c === 'string' ? chaveDoTexto(c) : '')) ?? [];
  // Dois títulos no próprio lugar bastam: a segunda linha de um cabeçalho com mescla repete "Depósito" e "Capacidade" e traz "Entrada" e "Saída".
  const ehCabecalho = (/** @type {LinhaLida['celulas']} */ celulas) => {
    const repetidos = celulas.filter((c, n) => titulos[n] && typeof c === 'string' && chaveDoTexto(c) === titulos[n]).length;
    return repetidos > 1 || (repetidos === 1 && celulas.filter((c) => c !== null).length === 1 && titulos.filter(Boolean).length === 1);
  };
  const ultimaCheia = linhas.reduce((n, l) => (l.celulas.filter((c) => !semValor(c)).length > 1 ? Math.max(n, l.numero) : n), cabecalho);
  const semSoma = new Set(usados.flatMap((c) => { const m = colunaDe.get(c.id); return m && !DE_NUMERO.has(c.tipo) ? [m.coluna] : []; }));
  // A última linha com algum campo que não é número: depois dela, só números são sobra. Conferindo de novo só algumas, não se sabe.
  const comNome = (/** @type {LinhaLida} */ l) => [...semSoma].some((n) => !semValor(l.celulas[n]));
  const ultimaComNome = escolhidos ? Infinity : linhas.reduce((n, l) => (l.numero > cabecalho && comNome(l) ? Math.max(n, l.numero) : n), 0) || Infinity;
  /** @type {Map<string, JaExiste[]>} */
  const noArquivo = new Map();
  /** @type {Map<string, { campo: string, valor: string, linhas: number }>} */
  const faltando = new Map();
  /** @type {LinhaConferida[]} */
  const saida = [];
  for (const l of linhas) {
    if (l.numero <= cabecalho) continue;
    /** @type {LinhaConferida} */
    const r = { numero: l.numero, situacao: 'PRONTA', corpo: null, motivos: [], avisos: [], chaves: [], alvo: null };
    saida.push(r);
    if (ehCabecalho(l.celulas)) { r.situacao = 'PULADA'; r.motivos.push({ codigo: 'CABECALHO_REPETIDO', mensagem: 'é o cabeçalho de novo' }); continue; }
    if (mapa.colunas.every((m) => semValor(l.celulas[m.coluna]))) { r.situacao = 'PULADA'; r.motivos.push({ codigo: 'LINHA_VAZIA', mensagem: 'nenhuma das colunas escolhidas está preenchida' }); continue; }
    if (ehTotal(l.celulas, semSoma) || ultimaCheia > cabecalho && l.numero > ultimaCheia && ehRodape(l.celulas) || l.numero > ultimaComNome && soNumeros(l.celulas)) { r.situacao = 'PULADA'; r.motivos.push({ codigo: 'LINHA_DE_TOTAL', mensagem: 'parece o total ou o rodapé da planilha' }); continue; }
    /** @type {Record<string, any>} */
    const valores = {};
    /** @type {Set<string>} */
    const dePadrao = new Set();
    /** @type {Motivo[]} */
    const vazios = [];
    for (const campo of usados) {
      const m = colunaDe.get(campo.id);
      const coluna = m?.coluna ?? null;
      const escrita = m ? l.celulas[m.coluna] ?? null : null;
      const celula = vaziaPara(campo, escrita, contexto) ? null : escrita;
      const padrao = celula === null ? mapa.padroes?.[campo.id] : undefined;
      const c = padrao === undefined ? converter(campo, celula, m?.formato ?? null, contexto) : converterPadrao(campo, padrao, contexto);
      if (padrao !== undefined) dePadrao.add(campo.id);
      if (c.erro) {
        r.motivos.push({ ...c.erro, mensagem: `${campo.nome}: ${c.erro.mensagem}`, campo: campo.id, coluna });
        if (c.erro.codigo === 'NAO_CADASTRADO' && typeof celula === 'string') {
          const valor = pareceDeGente(celula) ? ESCONDIDO : cortar(celula, 120);
          const k = `${campo.id}|${chaveDoTexto(valor)}`;
          const f = faltando.get(k);
          if (f) f.linhas += 1; else if (faltando.size < NAO_CADASTRADOS) faltando.set(k, { campo: campo.id, valor, linhas: 1 });
        }
        continue;
      }
      if (c.aviso) r.avisos.push({ codigo: 'AJUSTADO', mensagem: `${campo.nome}: ${c.aviso}`, campo: campo.id, coluna });
      if (c.valor !== null && c.valor !== undefined && !(Array.isArray(c.valor) && !c.valor.length)) valores[campo.id] = c.valor;
      else if (campo.obrigatorio) (mapa.atualizar ? vazios : r.motivos).push({ codigo: 'VAZIO', mensagem: `${campo.nome}: é obrigatório e está vazio`, campo: campo.id, coluna });
    }
    if (destino.junta) {
      // Planilha agrupada: a célula vazia embaixo de um produto é dele, e não uma linha solta.
      const vazia = semValor(l.celulas[colunaDe.get(destino.junta.campo)?.coluna ?? -1]);
      r.grupo = valores[destino.junta.campo]?.id ?? (vazia ? saida[saida.length - 2]?.grupo : null) ?? null;
    }
    // O valor para todas as linhas é de quem nasce: num cadastro que já existe, a célula vazia não mexe em nada.
    const mudando = mapa.atualizar && destino.mudar && !r.motivos.length ? destino.mudar.montar(Object.fromEntries(Object.entries(valores).filter(([id]) => !dePadrao.has(id))), contexto) : null;
    const achado = mudando ? (escolhidos ? { id: escolhidos.get(l.numero) ?? null, rotulo: '' } : alvoDaLinha(destino.chaves(mudando.corpo), existentes)) : null;
    if (achado === 'varios') { r.situacao = 'DUPLICADA'; r.motivos.push({ codigo: 'VARIOS_CADASTROS', mensagem: 'há mais de um cadastro que serve; não dá para saber qual mudar' }); continue; }
    r.alvo = achado?.id ?? null;
    if (mapa.atualizar && !r.alvo) r.motivos.push(...vazios, ...destino.campos.filter((c) => c.obrigatorio && !usados.includes(c)).map((c) => ({ codigo: 'VAZIO', mensagem: `é novo, e a planilha não traz "${c.nome}"`, campo: c.id, coluna: null })));
    if (!r.motivos.length) {
      const montado = mudando && r.alvo ? mudando : destino.montar(valores, contexto, dePadrao);
      const pular = /** @type {{ pular?: string }} */ (montado).pular;
      if (pular) { r.situacao = 'PULADA'; r.motivos.push({ codigo: 'NADA_A_LANCAR', mensagem: pular }); continue; }
      const { corpo, erros: daLinha = [], avisos: ditos = [] } = montado;
      const doAlvo = r.alvo && !escolhidos && !daLinha.length ? destino.mudar?.conferir?.(corpo, r.alvo, contexto, existentes) : null;
      const [erros, avisos] = [[...daLinha, ...(doAlvo?.erros ?? [])], [...ditos, ...(doAlvo?.avisos ?? [])]];
      r.avisos.push(...avisos.map((mensagem) => ({ codigo: 'AJUSTADO', mensagem })));
      const daRota = erros.length ? [] : validar(corpo, Boolean(r.alvo));
      for (const e of [...erros, ...daRota]) {
        const id = e.campo?.split('.').pop() ?? null;
        const campo = destino.campos.find((c) => c.id === id);
        r.motivos.push({ codigo: /** @type {any} */ (e).codigo ?? 'NAO_ACEITO', mensagem: campo ? `${campo.nome}: ${e.mensagem}` : e.mensagem, campo: campo?.id ?? null, coluna: (campo && colunaDe.get(campo.id)?.coluna) ?? null });
      }
      if (!r.motivos.length) r.corpo = corpo;
    }
    if (!r.corpo) { r.situacao = 'ERRO'; continue; }
    r.chaves = destino.chaves(r.corpo, valores);
    if (r.alvo) {
      const chave = `alvo=${r.alvo}`;
      const outra = noArquivo.get(chave)?.[0];
      if (outra) { r.situacao = 'DUPLICADA'; r.motivos.push({ codigo: 'REPETIDA_NO_ARQUIVO', mensagem: `muda o mesmo cadastro da ${outra.rotulo}` }); continue; }
      noArquivo.set(chave, [{ rotulo: `linha ${r.numero}` }]);
      r.avisos.push({ codigo: 'ATUALIZA', mensagem: `muda o cadastro que já existe${achado?.rotulo ? ` (${achado.rotulo})` : ''}` });
      continue;
    }
    const achadas = repeticoes(r.chaves, noArquivo, existentes);
    (achadas.some((a) => a.forca === 'igual') || !mapa.gravar_parecidas ? r.motivos : r.avisos).push(...achadas.map(semForca));
    if (r.motivos.length) { r.situacao = 'DUPLICADA'; continue; }
    for (const k of r.chaves) if (!k.ja_existe) noArquivo.set(k.chave, [...(noArquivo.get(k.chave) ?? []), { rotulo: `linha ${r.numero}`, distingue: k.distingue }]);
  }
  acertarGrupos(saida, destino.junta);
  return { linhas: saida, nao_cadastrados: [...faltando.values()].sort((a, b) => b.linhas - a.linhas) };
};

/** A linha e o cadastro têm sinais que se contradizem (o mesmo nome com outro CPF)? @param {ChaveDaLinha} k @param {JaExiste} x */
const contradiz = (k, x) => Object.entries(k.distingue ?? {}).some(([s, v]) => v && x.distingue?.[s] && x.distingue[s] !== v);
/** A chave de quem tem o mesmo nome, nos cadastros sem um código que identifique. */
const PELO_NOME = 'nome~';
/**
 * O cadastro que esta linha muda: o que tem o mesmo código, documento ou nome igual; sem nenhum, o único com o mesmo nome a menos de acento e maiúscula.
 * @param {readonly ChaveDaLinha[]} chaves @param {Map<string, JaExiste[]>} existentes @returns {JaExiste|'varios'|null}
 */
export const alvoDaLinha = (chaves, existentes) => {
  for (const serve of [(/** @type {ChaveDaLinha} */ k) => k.forca === 'igual', (/** @type {ChaveDaLinha} */ k) => k.chave.startsWith(PELO_NOME)]) {
    const achados = new Map(chaves.filter(serve).flatMap((k) => (existentes.get(k.chave) ?? []).filter((x) => !contradiz(k, x))).map((x) => [x.id, x]));
    if (achados.size) return achados.size === 1 ? [...achados.values()][0] : 'varios';
  }
  return null;
};

/**
 * O que esta linha repete. Se já é a mesma coisa que outra, o nome parecido não acrescenta nada.
 * @param {readonly ChaveDaLinha[]} chaves @param {Map<string, JaExiste[]>} noArquivo @param {Map<string, JaExiste[]>} existentes
 * @returns {Array<Motivo & { forca: string }>}
 */
export const repeticoes = (chaves, noArquivo, existentes) => {
  /** @type {Array<Motivo & { forca: string }>} */
  const achadas = [];
  for (const k of chaves) {
    const igual = (/** @type {Map<string, JaExiste[]>} */ m) => m.get(k.chave)?.find((x) => !contradiz(k, x));
    const cadastro = igual(existentes);
    const linha = cadastro ? null : igual(noArquivo);
    if (cadastro) achadas.push({ codigo: 'JA_CADASTRADA', mensagem: k.ja_existe ?? `${k.nome} de um cadastro que já existe (${cadastro.rotulo})`, forca: k.forca });
    else if (linha) achadas.push({ codigo: 'REPETIDA_NO_ARQUIVO', mensagem: `${k.nome} da ${linha.rotulo}`, forca: k.forca });
  }
  const iguais = achadas.filter((a) => a.forca === 'igual');
  return iguais.length ? iguais : achadas;
};
/** O motivo como fica guardado na linha. @param {Motivo & { forca: string }} m @returns {Motivo} */
export const semForca = ({ codigo, mensagem }) => ({ codigo, mensagem });

/** As linhas que a conferência deixou de fora ou não achou, para a pessoa ver antes de gravar. @param {readonly LinhaConferida[]} linhas @param {Correspondencia} mapa @param {Junta} [junta] @returns {string[]} */
export const avisosDasLinhas = (linhas, mapa, junta = undefined) => {
  const soltas = junta ? linhas.filter((l) => l.situacao === 'ERRO' && !l.grupo && l.motivos.some((m) => m.campo === junta.campo)).length : 0;
  const com = (/** @type {string} */ codigo) => linhas.filter((l) => l.motivos.some((m) => m.codigo === codigo));
  const numeros = (/** @type {readonly LinhaConferida[]} */ l) => `${l.slice(0, 10).map((x) => x.numero).join(', ')}${l.length > 10 ? ` e mais ${l.length - 10}` : ''}`;
  const totais = com('LINHA_DE_TOTAL');
  const quais = numeros(totais);
  const nada = com('NADA_A_LANCAR');
  const lidas = linhas.filter((l) => l.situacao !== 'PULADA');
  const achou = (/** @type {LinhaConferida} */ l) => l.alvo !== null || l.motivos.some((m) => m.codigo === 'VARIOS_CADASTROS');
  return [
    ...(totais.length ? [totais.length === 1 ? `a linha ${quais} parece o total ou o rodapé da planilha e não entra` : `as linhas ${quais} parecem total ou rodapé da planilha e não entram`] : []),
    ...(nada.length ? [`${nada.length === 1 ? `a linha ${numeros(nada)} não entra` : `as linhas ${numeros(nada)} não entram`}: ${nada[0].motivos[0].mensagem}`] : []),
    ...(soltas && linhas.some((l) => l.situacao === 'PRONTA') ? [`${soltas === 1 ? 'uma linha ficou sem produto reconhecido; se for de um' : `${soltas} linhas ficaram sem produto reconhecido; se alguma for de um`} que entra agora, corrija antes de gravar, porque depois ele não recebe mais saldo inicial`] : []),
    ...(mapa.atualizar && lidas.length && !lidas.some(achou) ? ['nenhuma linha foi achada no que já existe; confira se a coluna que diz qual é está certa, senão todas contam como cadastro novo'] : []),
  ];
};

/**
 * O que fica de fora ou merece um olhar antes de gravar: outras abas, colunas sem campo, linhas escondidas e datas que podem
 * estar trocadas. Nada disso impede; em silêncio é que viraria perda.
 * @param {{ aba: number, mapa: Correspondencia, abas: ReadonlyArray<{ nome: string, linhas: number, ocultas?: number }>, colunas: readonly ColunaVista[] }} p @returns {string[]}
 */
export const avisosDaSimulacao = ({ aba, mapa, abas, colunas }) => {
  const nome = (/** @type {string} */ t, /** @type {string} */ sem) => (!t || pareceDeGente(t) ? sem : `"${cortar(t, 60)}"`);
  const lista = (/** @type {string[]} */ l) => (l.length > 10 ? `${l.slice(0, 10).join(', ')} e mais ${l.length - 10}` : l.join(', '));
  const avisos = [];
  const outras = abas.filter((a, n) => n !== aba && a.linhas);
  if (outras.length) avisos.push(`só a aba "${abas[aba].nome}" entra; ficam de fora: ${lista(outras.map((a) => `"${a.nome}" (${a.linhas} ${a.linhas === 1 ? 'linha' : 'linhas'})`))}`);
  const ligadas = new Set(mapa.colunas.map((m) => m.coluna));
  const soltas = colunas.filter((c) => c.cheias && !ligadas.has(c.coluna));
  if (soltas.length) avisos.push(`colunas com dados que não foram ligadas a nenhum campo e não entram: ${lista(soltas.map((c) => nome(c.titulo, `coluna ${c.coluna + 1}`)))}`);
  const ocultas = abas[aba].ocultas ?? 0;
  if (ocultas) avisos.push(`${ocultas === 1 ? 'uma linha está oculta' : `${ocultas} linhas estão ocultas`} na planilha e entram mesmo assim`);
  for (const m of mapa.colunas) {
    const c = colunas.find((x) => x.coluna === m.coluna);
    if (c?.data?.trocadas && FORMATOS_DE_DATA.includes(m.formato ?? '')) avisos.push(`em ${nome(c.titulo, `coluna ${c.coluna + 1}`)}, as datas de verdade (${c.data.trocadas}) podem estar com o dia e o mês trocados desde a planilha; confira antes de gravar`);
  }
  return avisos;
};
