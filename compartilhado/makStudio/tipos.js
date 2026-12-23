/**
 * MAK Studio — tipos de campo.
 *
 * Cada tipo diz como o valor é guardado (`base`), como se confere e se limpa (`ler`), e que coluna do índice serve para
 * filtrar e ordenar (`indice`). Trocar o tipo de um campo só é direto entre tipos da mesma `base`.
 *
 * Forma guardada (a mesma no servidor, no aparelho e na exportação):
 *  - número: texto canônico ("1234.56"), nunca ponto flutuante;
 *  - data "AAAA-MM-DD", hora "HH:MM", data e hora em ISO (UTC);
 *  - escolha: id da opção; vínculo: `{ id, rotulo }`, com o nome do dia em que foi gravado;
 *  - arquivo: `{ arquivo_id, nome, mime, tamanho }`; o conteúdo fica fora do registro.
 *
 * `estado: 'preparado'` = o contrato existe, a peça ainda não: a definição pode citar o tipo no rascunho, mas não publica.
 */

import { decimal, lerGrandeza, unidadeCanonica } from '../plataforma/index.js';
import { DOCUMENTO, IMAGEM, bytesDoTipo, nomeDoArquivo } from './arquivos.js';
import { LIMITES, cortar, ehObjeto, semAcento, textoLimpo } from './constantes.js';

/**
 * @typedef {Record<string, any>} Campo
 * @typedef {{ ok: boolean, valor?: any, codigo?: string, mensagem?: string }} Leitura
 * @typedef {{ id: string, familia: string, nome: string, base: string, indice: 'texto'|'numero'|'data'|'codigo'|null,
 *   estado: 'funcional'|'preparado', apelido?: string, automatico?: boolean, grandeza?: string, unidade?: string, casas?: number,
 *   ler: (valor: any, campo: Campo, anterior?: any) => Leitura }} TipoDeCampo
 */

/** @param {any} valor @returns {Leitura} */
const certo = (valor) => ({ ok: true, valor });
/** @param {string} codigo @param {string} mensagem @returns {Leitura} */
const errado = (codigo, mensagem) => ({ ok: false, codigo, mensagem });

/** @param {unknown} v */
export const vazio = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** @param {{ max: number, linhas?: boolean, maiusculas?: boolean, padrao?: RegExp, aviso?: string }} o */
const texto = (o) => (/** @type {any} */ valor, /** @type {Campo} */ campo) => {
  if (typeof valor !== 'string') return errado('formato', 'deve ser texto');
  const limpo = (o.linhas ? valor.replace(/\r\n/g, '\n') : valor).trim();
  if (!limpo) return certo(null);
  if (!textoLimpo(limpo) || (!o.linhas && limpo.includes('\n'))) return errado('caractere_invalido', 'tem um caractere que não é aceito');
  const max = Math.min(o.max, Number(campo.max_caracteres) || o.max);
  if ([...limpo].length > max) return errado('tamanho', `passa de ${max} letras`);
  const v = o.maiusculas ? limpo.toUpperCase() : limpo;
  if (o.padrao && !o.padrao.test(v)) return errado('formato', o.aviso ?? 'não está no formato certo');
  return certo(v);
};

/** Tira zeros à direita e à esquerda: "010.50" → "10.5". @param {string} v */
const enxuto = (v) => {
  const [i, f = ''] = v.replace('-', '').split('.');
  const inteira = i.replace(/^0+(?=\d)/, '');
  const fracao = f.replace(/0+$/, '');
  const corpo = fracao ? `${inteira}.${fracao}` : inteira;
  return v.startsWith('-') && corpo !== '0' ? `-${corpo}` : corpo;
};

/** Casas decimais do campo (o do tipo quando a definição não diz). @param {Campo} campo @param {number} padrao */
const casasDe = (campo, padrao) => (Number.isInteger(campo.casas) ? campo.casas : padrao);

/** @param {string} a @param {string} b */
const comparar = (a, b) => decimal.comparar(decimal.lerDecimal(a), decimal.lerDecimal(b));

/** @param {{ casas: number, negativo?: boolean }} o */
const numero = (o) => (/** @type {any} */ valor, /** @type {Campo} */ campo) => {
  const bruto = typeof valor === 'number' && Number.isSafeInteger(valor) ? String(valor) : valor;
  if (typeof bruto !== 'string' || !/^-?\d{1,14}(\.\d{1,8})?$/.test(bruto.trim())) return errado('formato', 'deve ser um número');
  const v = enxuto(bruto.trim());
  const casas = casasDe(campo, o.casas);
  if ((v.split('.')[1] ?? '').length > casas) return errado('casas', casas === 0 ? 'não aceita casas decimais' : `aceita até ${casas} casas decimais`);
  if (v.startsWith('-') && !o.negativo && vazio(campo.minimo)) return errado('minimo', 'não pode ser negativo');
  if (!vazio(campo.minimo) && comparar(v, String(campo.minimo)) < 0) return errado('minimo', `deve ser no mínimo ${campo.minimo}`);
  if (!vazio(campo.maximo) && comparar(v, String(campo.maximo)) > 0) return errado('maximo', `deve ser no máximo ${campo.maximo}`);
  return certo(v);
};

/** @param {string} v */
const diaExiste = (v) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v && Number(v.slice(0, 4)) >= 1900;
};

/** @param {any} valor @param {Campo} campo */
const data = (valor, campo) => {
  if (typeof valor !== 'string' || !diaExiste(valor)) return errado('formato', 'deve ser uma data');
  if (campo.minimo && valor < campo.minimo) return errado('minimo', `deve ser a partir de ${campo.minimo}`);
  if (campo.maximo && valor > campo.maximo) return errado('maximo', `deve ser até ${campo.maximo}`);
  return certo(valor);
};
/** @param {any} valor */
const hora = (valor) => (typeof valor === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(valor) ? certo(valor) : errado('formato', 'deve ser uma hora'));
/** @param {any} valor */
const dataHora = (valor) => {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(valor)) return errado('formato', 'deve ser data e hora');
  const d = new Date(valor);
  // Em UTC o dia pode ser outro, e o banco não guarda o ano 10000.
  return Number.isNaN(d.getTime()) || !diaExiste(valor.slice(0, 10)) || !diaExiste(d.toISOString().slice(0, 10)) ? errado('formato', 'deve ser data e hora') : certo(d.toISOString());
};
/** @param {any} valor */
const periodo = (valor) => {
  if (!ehObjeto(valor) || !diaExiste(valor.de) || !diaExiste(valor.ate)) return errado('formato', 'deve ter começo e fim');
  return valor.ate < valor.de ? errado('periodo', 'o fim vem antes do começo') : certo({ de: valor.de, ate: valor.ate });
};

/** @param {Campo} campo @param {unknown} id */
const opcaoDo = (campo, id) => (Array.isArray(campo.opcoes) ? campo.opcoes.find((o) => o?.id === id) : undefined);
/** A opção desligada só vale onde já estava gravada. @param {Campo} campo @param {any} valor @param {any} anterior */
const opcaoDesligada = (campo, valor, anterior) => opcaoDo(campo, valor)?.inativa === true && !(Array.isArray(anterior) ? anterior : [anterior]).includes(valor);
const desligada = (/** @type {Campo} */ campo, /** @type {unknown} */ id) => errado('opcao_inativa', `não aceita mais "${opcaoDo(campo, id)?.rotulo}"`);
/** @param {any} valor @param {Campo} campo @param {any} [anterior] */
const lista = (valor, campo, anterior) => {
  if (typeof valor !== 'string' || !opcaoDo(campo, valor)) return errado('opcao', 'não é uma opção da lista');
  return opcaoDesligada(campo, valor, anterior) ? desligada(campo, valor) : certo(valor);
};
/** @param {any} valor @param {Campo} campo @param {any} [anterior] */
const listaMultipla = (valor, campo, anterior) => {
  if (!Array.isArray(valor)) return errado('formato', 'deve ser uma lista');
  if (valor.some((v) => typeof v !== 'string' || !opcaoDo(campo, v))) return errado('opcao', 'tem uma opção que não é da lista');
  const fora = valor.find((v) => opcaoDesligada(campo, v, anterior));
  if (fora !== undefined) return desligada(campo, fora);
  const escolhidas = new Set(valor);
  return certo(campo.opcoes.filter((/** @type {any} */ o) => escolhidas.has(o.id)).map((/** @type {any} */ o) => o.id));
};
/** @param {any} valor */
const simNao = (valor) => (typeof valor === 'boolean' ? certo(valor) : errado('formato', 'deve ser sim ou não'));

/** @param {any} v */
const umVinculo = (v) => {
  if (!ehObjeto(v) || typeof v.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(v.id)) return null;
  return { id: v.id, rotulo: typeof v.rotulo === 'string' && textoLimpo(v.rotulo) ? cortar(v.rotulo.trim(), 200) : '' };
};
/** @param {any} valor @param {Campo} campo */
const vinculo = (valor, campo) => {
  if (campo.multiplo === true) {
    if (!Array.isArray(valor) || valor.length > LIMITES.linhas) return errado('formato', 'deve ser uma lista de cadastros');
    const lidos = valor.map(umVinculo);
    if (lidos.some((v) => v === null)) return errado('formato', 'tem um cadastro inválido');
    const vistos = new Set();
    return certo(lidos.filter((v) => (vistos.has(v?.id) ? false : vistos.add(v?.id))));
  }
  const v = umVinculo(valor);
  return v ? certo(v) : errado('formato', 'deve ser um cadastro escolhido');
};

/** @param {RegExp} aceitos @param {number} [teto] quantos o tipo aceita, quando não é o limite de sempre */
const arquivos = (aceitos, teto = LIMITES.arquivosPorCampo) => (/** @type {any} */ valor, /** @type {Campo} */ campo) => {
  if (!Array.isArray(valor)) return errado('formato', 'deve ser uma lista de arquivos');
  const lidos = [];
  for (const a of valor) {
    if (!ehObjeto(a) || typeof a.arquivo_id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(a.arquivo_id)) return errado('formato', 'tem um arquivo inválido');
    if (typeof a.mime !== 'string' || !aceitos.test(a.mime)) return errado('arquivo', 'tem um arquivo de tipo não aceito');
    if (!Number.isInteger(a.tamanho) || a.tamanho < 1 || a.tamanho > bytesDoTipo(a.mime)) return errado('arquivo', 'tem um arquivo grande demais');
    const nome = aceitos === DOCUMENTO ? nomeDoArquivo(a.nome, a.mime) : String(a.nome ?? '');
    // A mesma foto duas vezes é uma foto só.
    if (!lidos.some((l) => l.arquivo_id === a.arquivo_id)) lidos.push({ arquivo_id: a.arquivo_id, nome: textoLimpo(nome) ? cortar(nome, 120) : '', mime: a.mime, tamanho: a.tamanho });
  }
  const max = Math.min(Number(campo.limite) || teto, teto);
  return lidos.length > max ? errado('quantidade', `aceita até ${max} arquivo${max > 1 ? 's' : ''}`) : certo(lidos);
};

/** @param {any} valor */
const gps = (valor) => {
  if (!ehObjeto(valor)) return errado('formato', 'deve ser uma posição');
  const { lat, lng, precisao_m: precisao } = valor;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) return errado('formato', 'deve ser uma posição válida');
  /** @type {Record<string, any>} */
  const v = { lat: Number(lat.toFixed(7)), lng: Number(lng.toFixed(7)) };
  if (typeof precisao === 'number' && precisao >= 0 && precisao < 100000) v.precisao_m = Math.round(precisao);
  if (typeof valor.em === 'string' && !Number.isNaN(Date.parse(valor.em))) v.em = new Date(valor.em).toISOString();
  return certo(v);
};

/** @param {any} valor */
const linhas = (valor) => {
  if (!Array.isArray(valor)) return errado('formato', 'deve ser uma lista de itens');
  if (valor.length > LIMITES.linhas) return errado('quantidade', `aceita até ${LIMITES.linhas} itens`);
  const vistos = new Set();
  for (const l of valor) {
    if (!ehObjeto(l) || typeof l.linha_id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(l.linha_id) || !ehObjeto(l.valores)) return errado('formato', 'tem um item inválido');
    if (vistos.has(l.linha_id)) return errado('repetido', 'tem um item repetido');
    vistos.add(l.linha_id);
  }
  return certo(valor.map((l) => ({ linha_id: l.linha_id, valores: l.valores })));
};

const automatico = () => errado('automatico', 'é preenchido pelo sistema');

const URL_WEB = /^https?:\/\/[^\s<>"']{3,}$/i;
/** @type {TipoDeCampo[]} */
const LISTA = [
  // Textos
  { id: 'texto_curto', familia: 'texto', nome: 'Texto curto', base: 'texto', indice: 'texto', estado: 'funcional', ler: texto({ max: LIMITES.textoCurto }) },
  { id: 'texto_longo', familia: 'texto', nome: 'Texto longo', base: 'texto_longo', indice: null, estado: 'funcional', ler: texto({ max: LIMITES.textoLongo, linhas: true }) },
  { id: 'observacoes', familia: 'texto', nome: 'Observações', base: 'texto_longo', indice: null, estado: 'funcional', ler: texto({ max: LIMITES.textoLongo, linhas: true }) },
  { id: 'email', familia: 'texto', nome: 'E-mail', base: 'texto', indice: 'texto', estado: 'funcional', ler: texto({ max: 254, padrao: /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/, aviso: 'deve ser um e-mail' }) },
  { id: 'telefone', familia: 'texto', nome: 'Telefone', base: 'texto', indice: 'texto', estado: 'funcional', ler: texto({ max: 30, padrao: /^\+?[\d\s().-]{6,}$/, aviso: 'deve ser um telefone' }) },
  { id: 'url', familia: 'texto', nome: 'Endereço de site', base: 'texto', indice: 'texto', estado: 'funcional', ler: texto({ max: 2000, padrao: URL_WEB, aviso: 'deve começar com http:// ou https://' }) },
  { id: 'codigo', familia: 'texto', nome: 'Código', base: 'texto', indice: 'texto', estado: 'funcional', ler: texto({ max: 60, maiusculas: true, padrao: /^[0-9A-Z][0-9A-Z ./_-]*$/, aviso: 'aceita letras, números, ponto, barra e hífen' }) },
  { id: 'numero_automatico', familia: 'texto', nome: 'Número automático', base: 'sequencia', indice: null, estado: 'funcional', automatico: true, ler: automatico },
  // Números
  { id: 'inteiro', familia: 'numero', nome: 'Número inteiro', base: 'numero', indice: 'numero', estado: 'funcional', casas: 0, ler: numero({ casas: 0, negativo: true }) },
  { id: 'decimal', familia: 'numero', nome: 'Número decimal', base: 'numero', indice: 'numero', estado: 'funcional', casas: 4, ler: numero({ casas: 4, negativo: true }) },
  { id: 'percentual', familia: 'numero', nome: 'Percentual', base: 'numero', indice: 'numero', estado: 'funcional', casas: 2, unidade: '%', ler: numero({ casas: 2 }) },
  { id: 'monetario', familia: 'numero', nome: 'Dinheiro', base: 'numero', indice: 'numero', estado: 'funcional', casas: 2, grandeza: 'dinheiro', ler: numero({ casas: 2 }) },
  { id: 'quantidade', familia: 'numero', nome: 'Quantidade', base: 'numero', indice: 'numero', estado: 'funcional', casas: 4, ler: numero({ casas: 4 }) },
  { id: 'peso', familia: 'numero', nome: 'Peso', base: 'numero', indice: 'numero', estado: 'funcional', casas: 3, grandeza: 'massa', ler: numero({ casas: 3 }) },
  { id: 'area', familia: 'numero', nome: 'Área', base: 'numero', indice: 'numero', estado: 'funcional', casas: 4, grandeza: 'area', ler: numero({ casas: 4 }) },
  { id: 'volume', familia: 'numero', nome: 'Volume', base: 'numero', indice: 'numero', estado: 'funcional', casas: 4, grandeza: 'volume', ler: numero({ casas: 4 }) },
  { id: 'distancia', familia: 'numero', nome: 'Distância', base: 'numero', indice: 'numero', estado: 'funcional', casas: 3, grandeza: 'distancia', ler: numero({ casas: 3 }) },
  { id: 'horimetro', familia: 'numero', nome: 'Horímetro', base: 'numero', indice: 'numero', estado: 'funcional', casas: 1, grandeza: 'tempo', ler: numero({ casas: 1 }) },
  { id: 'quilometragem', familia: 'numero', nome: 'Quilometragem', base: 'numero', indice: 'numero', estado: 'funcional', casas: 1, grandeza: 'distancia', ler: numero({ casas: 1 }) },
  { id: 'duracao', familia: 'data', nome: 'Duração (minutos)', base: 'numero', indice: 'numero', estado: 'funcional', casas: 0, grandeza: 'tempo', unidade: 'min', ler: numero({ casas: 0 }) },
  // Datas
  { id: 'data', familia: 'data', nome: 'Data', base: 'data', indice: 'data', estado: 'funcional', ler: data },
  { id: 'hora', familia: 'data', nome: 'Hora', base: 'hora', indice: 'texto', estado: 'funcional', ler: hora },
  { id: 'data_hora', familia: 'data', nome: 'Data e hora', base: 'data_hora', indice: 'data', estado: 'funcional', ler: dataHora },
  { id: 'periodo', familia: 'data', nome: 'Período', base: 'periodo', indice: null, estado: 'funcional', ler: periodo },
  // Escolhas
  { id: 'lista', familia: 'escolha', nome: 'Lista de opções', base: 'opcao', indice: 'codigo', estado: 'funcional', ler: lista },
  { id: 'lista_multipla', familia: 'escolha', nome: 'Lista com várias escolhas', base: 'opcoes', indice: 'codigo', estado: 'funcional', ler: listaMultipla },
  { id: 'situacao', familia: 'escolha', nome: 'Situação', base: 'opcao', indice: 'codigo', estado: 'funcional', ler: lista },
  { id: 'categoria', familia: 'escolha', nome: 'Categoria', base: 'opcao', indice: 'codigo', estado: 'funcional', ler: lista },
  { id: 'classificacao', familia: 'escolha', nome: 'Classificação', base: 'opcao', indice: 'codigo', estado: 'funcional', ler: lista },
  { id: 'sim_nao', familia: 'escolha', nome: 'Sim ou não', base: 'logico', indice: 'codigo', estado: 'funcional', ler: simNao },
  { id: 'marcacao', familia: 'escolha', nome: 'Caixa de marcar', base: 'logico', indice: 'codigo', estado: 'funcional', ler: simNao },
  // Vínculos (o cadastro de destino vai em `alvo`)
  { id: 'vinculo', familia: 'vinculo', nome: 'Cadastro relacionado', base: 'vinculo', indice: 'codigo', estado: 'funcional', ler: vinculo },
  // Arquivos e lugar
  { id: 'foto', familia: 'arquivo', nome: 'Fotografia', base: 'arquivos', indice: null, estado: 'funcional', ler: arquivos(IMAGEM) },
  { id: 'assinatura', familia: 'arquivo', nome: 'Assinatura', base: 'arquivos', indice: null, estado: 'funcional', ler: arquivos(/^image\/png$/, 1) },
  { id: 'documento', familia: 'arquivo', nome: 'Documento', base: 'arquivos', indice: null, estado: 'funcional', ler: arquivos(DOCUMENTO) },
  // O mesmo que Documento: fica para a definição que já o cita, e não se oferece.
  { id: 'anexo', familia: 'arquivo', nome: 'Anexo', base: 'arquivos', indice: null, estado: 'funcional', apelido: 'documento', ler: arquivos(DOCUMENTO) },
  { id: 'gps', familia: 'lugar', nome: 'Posição GPS', base: 'gps', indice: null, estado: 'funcional', ler: gps },
  { id: 'ponto_geografico', familia: 'lugar', nome: 'Ponto marcado no mapa', base: 'gps', indice: null, estado: 'funcional', ler: gps },
  { id: 'codigo_lido', familia: 'texto', nome: 'Código lido (barras ou QR)', base: 'texto', indice: 'texto', estado: 'funcional', ler: texto({ max: LIMITES.textoCurto }) },
  // Avançados
  { id: 'formula', familia: 'avancado', nome: 'Campo calculado', base: 'numero', indice: 'numero', estado: 'funcional', casas: 2, automatico: true, ler: automatico },
  { id: 'data_calculada', familia: 'avancado', nome: 'Data calculada', base: 'data', indice: 'data', estado: 'funcional', automatico: true, ler: automatico },
  { id: 'totalizador', familia: 'avancado', nome: 'Total dos itens', base: 'numero', indice: 'numero', estado: 'funcional', casas: 2, automatico: true, ler: automatico },
  { id: 'subtabela', familia: 'avancado', nome: 'Lista de itens', base: 'linhas', indice: null, estado: 'funcional', ler: linhas },
];

/** @type {ReadonlyMap<string, TipoDeCampo>} */
export const TIPOS = new Map(LISTA.map((t) => [t.id, Object.freeze(t)]));
/** @param {unknown} id */
export const tipoDe = (id) => TIPOS.get(String(id));
/** Somar uma leitura (horímetro, km) ou um percentual não diz nada. */
export const NAO_SE_SOMAM = Object.freeze(['percentual', 'horimetro', 'quilometragem']);

/** O catálogo de tipos para a tela do construtor e para a IA (sem as funções). */
export const catalogoDeTipos = () => LISTA.map((t) => Object.fromEntries(Object.entries(t).filter(([k]) => k !== 'ler')));

/** Guarda documento (PDF, planilha ou imagem)? @param {Campo} campo */
export const ehDocumento = (campo) => campo?.tipo === 'documento' || campo?.tipo === 'anexo';

/** Tipo que a pessoa não preenche. @param {Campo} campo */
export const campoAutomatico = (campo) => tipoDe(campo?.tipo)?.automatico === true;

/** Tipo que sai de uma conta (número ou data). @param {Campo} campo */
export const campoCalculado = (campo) => campoAutomatico(campo) && campo.tipo !== 'numero_automatico';
/** Tipo cuja conta a pessoa monta em `formula`. @param {unknown} tipo */
export const levaFormula = (tipo) => tipo === 'formula' || tipo === 'data_calculada';

/**
 * Casas decimais do campo numérico. O total que não diz as suas tem, pelo menos, as do campo que soma: por isso `campos`, os
 * do mesmo módulo. @param {Campo} campo @param {readonly Campo[]} [campos] @returns {number}
 */
export const casasDoCampo = (campo, campos = []) => {
  const casas = casasDe(campo, tipoDe(campo?.tipo)?.casas ?? 0);
  if (campo?.tipo !== 'totalizador' || Number.isInteger(campo.casas)) return casas;
  const somado = campos.find((c) => c.id === campo.total?.itens)?.campos?.find((/** @type {Campo} */ f) => f.id === campo.total.campo);
  return somado ? Math.max(casas, casasDoCampo(somado)) : casas;
};

/** Grandeza declarada do número (massa, área, dinheiro… ou expoentes, como `{ dinheiro: 1, volume: -1 }`). @param {Campo} campo */
export const grandezaDoCampo = (campo) => campo?.grandeza ?? tipoDe(campo?.tipo)?.grandeza ?? null;

/** Unidade em que o número é guardado: a do campo, a do tipo ou a canônica da grandeza (kg, ha, L, km, h). @param {Campo} campo */
export const unidadeDoCampo = (campo) => {
  if (campo?.unidade || tipoDe(campo?.tipo)?.unidade) return campo.unidade ?? tipoDe(campo.tipo)?.unidade ?? null;
  const g = grandezaDoCampo(campo);
  return g ? unidadeCanonica(lerGrandeza(g)) : null;
};

/**
 * Confere e limpa o valor de um campo. Vazio vira `null`; a obrigatoriedade é de quem chama.
 * @param {Campo} campo @param {any} valor @param {any} [anterior] o que já estava gravado @returns {Leitura}
 */
export const lerValor = (campo, valor, anterior) => {
  const tipo = tipoDe(campo?.tipo);
  if (!tipo) return errado('tipo_desconhecido', 'é de um tipo que não existe');
  if (tipo.automatico) return tipo.ler(valor, campo);
  if (vazio(valor)) return certo(null);
  return tipo.ler(valor, campo, anterior);
};

/** Resultado de conta com as casas do campo, sem zeros sobrando; `null` = maior do que o banco guarda. @param {string} valor @param {number} casas @returns {string|null} */
export const contaParaGuardar = (valor, casas) => (/^-?\d{1,30}(\.|$)/.test(valor) ? enxuto(decimal.escreverDecimal(decimal.lerDecimal(valor), casas)) : null);

/** A data de uma conta, ou `null` fora do que um campo de data aceita. @param {unknown} valor */
export const dataParaGuardar = (valor) => (typeof valor === 'string' && diaExiste(valor) ? valor : null);

/** Texto como o índice o guarda: sem acento e minúsculo, para achar do jeito que se digita. @param {Campo} campo @param {any} v */
export const textoDoIndice = (campo, v) => cortar(tipoDe(campo.tipo)?.base === 'texto' ? semAcento(v) : String(v), 190);

/**
 * As linhas do índice de um valor (uma por escolha ou vínculo). Escolha e cadastro guardam o código, para filtrar, e o
 * nome, para ordenar. Só para campo marcado como pesquisável.
 * @param {Campo} campo @param {any} valor
 * @returns {Array<{ ordem: number, texto: string|null, numero: string|null, data: string|null, codigo: string|null }>}
 */
export const linhasDoIndice = (campo, valor) => {
  const tipo = tipoDe(campo?.tipo);
  if (!tipo?.indice || vazio(valor)) return [];
  const nada = { texto: null, numero: null, data: null, codigo: null };
  const itens = Array.isArray(valor) ? valor : [valor];
  return itens.map((v, ordem) => {
    if (tipo.indice === 'numero') return { ordem, ...nada, numero: String(v) };
    if (tipo.indice === 'data') return { ordem, ...nada, data: tipo.base === 'data' ? `${v}T00:00:00.000Z` : String(v) };
    if (tipo.indice === 'texto') return { ordem, ...nada, texto: textoDoIndice(campo, v) };
    const [codigo, nome] = tipo.base === 'vinculo' ? [v.id, v.rotulo] : typeof v === 'boolean' ? (v ? ['sim', 'sim'] : ['nao', 'nao']) : [String(v), opcaoDo(campo, v)?.rotulo ?? v];
    return { ordem, ...nada, codigo, texto: cortar(semAcento(nome), 190) };
  });
};
