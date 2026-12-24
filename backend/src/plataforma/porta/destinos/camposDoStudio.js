/**
 * Campo criado no MAK Studio como coluna de planilha (D-PROD-796): o mesmo caminho para o módulo criado e para os campos a
 * mais de um cadastro do sistema.
 *
 * O texto da célula vira o valor que o registro guarda, e a linha passa por `prepararRegistro`, a mesma conferência da
 * gravação. Aqui nada se completa nem se calcula: isso é da rota, que confere tudo de novo.
 */
import { campoAutomatico, campoDe, camposVivos, casasDoCampo, ehDocumento, etapasDe, lerValor, podeEditarCampo, podeVerCampo, prepararRegistro, tipoDe, tituloDoRegistro, vazio } from '../../../../../compartilhado/makStudio/index.js';
import { listaDeNomes } from '../../../../../compartilhado/plataforma/importador/index.js';
import { diaEHoraNoFuso } from '../../../modules/lancamentosTarefa/tarefaRegras.js';
import { listarCadastro } from '../listaCadastros.js';
import { TETO_DE_CADASTROS } from './comum.js';

/** @typedef {Record<string, any>} Campo @typedef {import('../../../../../compartilhado/makStudio/acesso.js').GruposDaPessoa} Grupos */
/** @typedef {import('../../../../../compartilhado/plataforma/importador/reconhecer.js').Campo & { criado?: boolean }} CampoDaPlanilha */

/** O comando de sempre do registro. O recibo da linha da planilha é também o código do registro que ela cria. */
export const CRIAR_REGISTRO = Object.freeze({
  id: 'studio.registro.criar', descricao: 'Lança um registro num módulo criado.', rota: { metodo: 'POST', url: '/studio/registros' }, corpo_fixo: { acao: 'criar', ambiente: 'real' },
  recibo: { campo: 'operation_id' }, recibo_no_registro: 'registro_id',
});
/** O mesmo comando, num registro que já existe. */
export const MUDAR_REGISTRO = Object.freeze({ id: 'studio.registro.alterar', rota: CRIAR_REGISTRO.rota });
/** Os registros de outro módulo que se leem para achar pelo nome, e os deste para achar repetição: os mais novos. */
export const TETO_DE_REGISTROS = 20_000;
/** O valor inicial que é o dia ou a hora de quem lança. */
const DO_DIA = ['hoje', 'agora'];
const MAIOR = '99999999999999';
const FORA = Object.freeze(/** @type {Record<string, string>} */ ({ arquivos: 'foto se põe na tela, depois de importar', linhas: 'a lista de itens se preenche na tela, depois de importar', gps: 'a posição se marca na tela, depois de importar', periodo: 'o período se preenche na tela, depois de importar' }));

/** @param {Campo} c @param {number} [padrao] */
const letras = (c, padrao) => { const n = Math.min(Number(c.max_caracteres) || Infinity, padrao ?? Infinity); return Number.isFinite(n) ? { maximo_de_letras: n } : {}; };
/** O tipo de coluna que lê este campo; `null` quando ele não cabe numa célula. @param {Campo} c @returns {Record<string, any>|null} */
const leitura = (c) => {
  switch (tipoDe(c.tipo)?.base) {
    case 'texto':
      if (c.tipo === 'email') return { tipo: 'email', conteudo: 'email' };
      if (c.tipo === 'telefone') return { tipo: 'codigo', conteudo: 'telefone', ...letras(c, 30) };
      if (c.tipo === 'codigo_lido') return { tipo: 'codigo', ...letras(c, 255) };
      return c.tipo === 'codigo' ? { tipo: 'codigo', ...letras(c, 60) } : { tipo: 'texto', ...letras(c, c.tipo === 'url' ? 2000 : 255) };
    case 'texto_longo': return { tipo: 'texto', ...letras(c, 4000) };
    case 'numero': {
      const casas = casasDoCampo(c);
      const negativo = ['inteiro', 'decimal'].includes(c.tipo);
      const [minimo, maximo] = [vazio(c.minimo) ? (negativo ? `-${MAIOR}` : '0') : String(c.minimo), vazio(c.maximo) ? MAIOR : String(c.maximo)];
      return { tipo: c.tipo === 'monetario' ? 'dinheiro' : casas === 0 ? 'inteiro' : 'decimal', casas, minimo, maximo, ...(c.tipo === 'percentual' ? { porcento: true } : {}) };
    }
    case 'data': return { tipo: 'data' };
    case 'data_hora': return { tipo: 'data_hora' };
    case 'hora': return { tipo: 'hora' };
    case 'logico': return { tipo: 'booleano' };
    case 'opcao': return { tipo: 'opcao' };
    case 'opcoes': return { tipo: 'opcao', varios: true };
    case 'vinculo': return { tipo: 'opcao', ...(c.multiplo === true ? { varios: true } : {}) };
    default: return null;
  }
};
/** Cabe numa célula, ou num valor só? @param {Campo} c */
export const seLeDeUmaCelula = (c) => leitura(c) !== null;
/** A pessoa preenche este campo no formulário? @param {Campo} c @param {Grupos} grupos */
const preenche = (c, grupos) => !campoAutomatico(c) && !c.copiado_de && c.oculto !== true && c.visivel !== false && c.somente_leitura !== true && podeVerCampo(c, grupos) && podeEditarCampo(c, grupos);

/**
 * O que uma definição oferece à planilha. `prefixo`: separa o campo criado do campo do próprio cadastro com o mesmo código.
 * `impede`: o campo obrigatório que não cabe numa célula; com ele, nenhuma linha entraria. `escondidos`: há campo que esta pessoa não vê.
 * @param {any} doc @param {Grupos} grupos @param {string} [prefixo]
 */
export const colunasDe = (doc, grupos, prefixo = '') => {
  /** @type {CampoDaPlanilha[]} */ const campos = [];
  /** @type {Array<{ sinonimos: string[], motivo: string }>} */ const fora = [];
  /** @type {string|null} */ let impede = null;
  let escondidos = false;
  const etapa = etapasDe(doc)?.campo;
  for (const c of camposVivos(doc)) {
    if (!podeVerCampo(c, grupos)) { escondidos = true; continue; }
    if (c.id === etapa) { fora.push({ sinonimos: [String(c.rotulo)], motivo: 'todo registro começa na primeira etapa; passe para as outras na tela, depois de importar' }); continue; }
    const base = String(tipoDe(c.tipo)?.base);
    const le = leitura(c);
    // Sempre obrigatório, sem valor inicial e sempre à vista: a planilha tem de trazer. O que depende de outro campo se confere linha a linha.
    // "Hoje" serve a quem lança na hora; numa planilha, a data que falta não é a de quem importa.
    const pede = c.obrigatorio === true && (vazio(c.padrao) || DO_DIA.includes(c.padrao)) && c.visivel_se === undefined && preenche(c, grupos);
    if (le && preenche(c, grupos)) campos.push(/** @type {any} */ ({ id: `${prefixo}${c.id}`, nome: String(c.rotulo), ...le, ...(pede ? { obrigatorio: true } : {}), criado: true }));
    else {
      fora.push({ sinonimos: [String(c.rotulo)], motivo: c.copiado_de ? 'vem sozinho do cadastro escolhido' : campoAutomatico(c) ? 'o sistema calcula este campo' : ehDocumento(c) ? 'documento se põe na tela, depois de importar' : FORA[base] ?? 'este campo não se preenche por planilha' });
      if (pede) impede ??= String(c.rotulo);
    }
  }
  return { campos, fora, impede, escondidos };
};

/** Data e hora da planilha são as da fazenda; duas voltas acertam também o dia em que o fuso muda de hora. @param {string} v "AAAA-MM-DDTHH:MM", ou já com o fuso @param {string} fuso */
const instante = (v, fuso) => {
  if (!/T\d{2}:\d{2}$/.test(v)) return v;
  const alvo = Date.parse(`${v}:00Z`);
  let t = alvo;
  for (let i = 0; i < 2; i += 1) { const { dia, hora } = diaEHoraNoFuso(new Date(t), fuso); t += alvo - Date.parse(`${dia}T${hora}Z`); }
  return new Date(t).toISOString();
};
const soONome = (/** @type {any} */ v) => ({ id: v.id, rotulo: v.rotulo });

/**
 * As listas de escolha: as opções do campo e, no cadastro relacionado, os itens que ESTA pessoa pode escolher.
 * @param {any} db @param {Campo[]} campos @param {{ pessoa: any, empresaId: string, modulos: ReadonlyMap<string, any>, prefixo?: string }} o `pessoa`: o acesso relido do banco; `modulos`: o documento em vigor dos que ela vê
 * @returns {Promise<Record<string, import('../../../../../compartilhado/plataforma/importador/valores.js').ListaDeNomes>>}
 */
export const listasDe = async (db, campos, { pessoa, empresaId, modulos, prefixo = '' }) => {
  /** @type {Map<string, Promise<any[]>>} */
  const lidos = new Map();
  const itensDe = (/** @type {Campo} */ c) => {
    const [alvo, so_nome] = [String(c.alvo), c.so_nome === true];
    const k = `${alvo}|${so_nome}`;
    if (!lidos.has(k)) lidos.set(k, alvo.startsWith('modulo:') ? registrosPeloNome(db, alvo.slice(7), modulos, pessoa.clienteId, empresaId) : cadastrosPeloNome(db, alvo, pessoa, empresaId, so_nome));
    return /** @type {Promise<any[]>} */ (lidos.get(k));
  };
  /** @type {Record<string, any>} */
  const listas = {};
  for (const c of campos) {
    const base = tipoDe(c.tipo)?.base;
    if (base === 'opcao' || base === 'opcoes') listas[`${prefixo}${c.id}`] = listaDeNomes((c.opcoes ?? []).filter((/** @type {any} */ o) => o.inativa !== true).map((/** @type {any} */ o) => ({ valor: o.id, nomes: [o.rotulo] })));
    if (base === 'vinculo') listas[`${prefixo}${c.id}`] = listaDeNomes(await itensDe(c));
  }
  return listas;
};
/** A máquina também se acha pela frota e pela placa. @param {any} db @param {string} alvo @param {any} pessoa @param {string} empresaId @param {boolean} so_nome */
const cadastrosPeloNome = async (db, alvo, pessoa, empresaId, so_nome) => {
  const { itens } = await listarCadastro(db, pessoa, alvo, empresaId, { so_nome, limite: TETO_DE_CADASTROS });
  // Pôr-se como responsável não pede ver a lista de usuários.
  const todos = alvo === 'usuario' && !itens.some((i) => i.id === pessoa.usuario.id) ? [...itens, { ...pessoa.usuario, dados: {}, listas: {} }] : itens;
  return todos.map((valor) => ({ valor, nomes: [valor.rotulo, valor.dados.codigo_frota, valor.dados.placa] }));
};
/** @param {any} db @param {string} id @param {ReadonlyMap<string, any>} modulos @param {string} cliente_id @param {string} empresa_id */
const registrosPeloNome = async (db, id, modulos, cliente_id, empresa_id) => {
  const doc = modulos.get(id);
  if (!doc) return [];
  const linhas = await db.registroStudio.findMany({ where: { cliente_id, definicao_id: id, empresa_id, ambiente: 'real', excluido_em: null, situacao: { not: 'cancelado' } }, select: { id: true, numero: true, valores: true }, orderBy: { numero: 'desc' }, take: TETO_DE_REGISTROS });
  return linhas.map((/** @type {any} */ r) => { const rotulo = tituloDoRegistro(doc, r.valores, r.numero); return { valor: { id: r.id, rotulo, dados: {}, listas: {} }, nomes: [rotulo], numero: r.numero }; });
};

/**
 * Só o que a planilha trouxe, como o registro o guarda: é o que muda num registro que já existe. O resto da conferência é da gravação.
 * @param {any} doc @param {Record<string, any>} lidos @param {string} fuso @returns {{ valores: Record<string, any>, erros: Array<{ campo: string|null, mensagem: string }> }}
 */
export const valoresLidos = (doc, lidos, fuso) => {
  /** @type {Record<string, any>} */ const valores = {};
  /** @type {Array<{ campo: string|null, mensagem: string }>} */ const erros = [];
  for (const c of camposVivos(doc)) {
    const v = lidos[c.id];
    if (v === undefined) continue;
    const base = tipoDe(c.tipo)?.base;
    valores[c.id] = base === 'data_hora' ? instante(v, fuso) : base === 'vinculo' ? (Array.isArray(v) ? v.map(soONome) : soONome(v)) : v;
    const aceitos = c.restrito_por ? lidos[c.restrito_por.vinculo]?.listas?.[c.restrito_por.lista] : null;
    if (aceitos && [v].flat().some((/** @type {any} */ x) => !aceitos.includes(x.id))) erros.push({ campo: c.id, mensagem: `não serve para ${lidos[c.restrito_por.vinculo].rotulo}` });
  }
  return { valores, erros };
};

/** O motivo sem o nome do campo na frente: quem mostra a linha já o põe. @param {any} doc @param {any[]} erros */
const semONome = (doc, erros) => erros.map((e) => {
  const nome = String(campoDe(doc, String(e.campo))?.rotulo ?? '');
  return { campo: e.campo, mensagem: nome && !e.item && e.mensagem.startsWith(`${nome} `) ? e.mensagem.slice(nome.length + 1) : e.mensagem };
});

/**
 * O que a mudança faz no registro que já existe, pela conferência da gravação: o que ela recusaria, o que não vale para ele e o que ele deixa de ter.
 * @param {any} doc @param {Record<string, any>} novos como `valoresLidos` devolve @param {Record<string, any>} anteriores @param {{ grupos: Grupos, hoje: string, agora: string, fuso: string, usuario: { id: string, rotulo: string } }} ctx
 * @returns {{ erros: Array<{ campo: string|null, mensagem: string }>, avisos: string[] }}
 */
export const mudancaDoStudio = (doc, novos, anteriores, ctx) => {
  const r = prepararRegistro(doc, novos, { grupos: ctx.grupos, anteriores, hoje: ctx.hoje, agora: ctx.agora, usuario: ctx.usuario });
  const avisos = r.avisos.map((a) => a.mensagem);
  for (const c of camposVivos(doc)) {
    if (!r.ocultos.includes(c.id) || !podeVerCampo(c, ctx.grupos)) continue;
    if (!vazio(novos[c.id])) avisos.push(`${c.rotulo}: não vale para este registro e fica de fora`);
    else if (!vazio(anteriores[c.id])) avisos.push(`${c.rotulo}: deixa de valer com esta mudança e fica em branco`);
  }
  return { erros: semONome(doc, r.erros), avisos };
};
/** O registro já tem tudo isto? @param {any} doc @param {Record<string, any>} novos @param {Record<string, any>} atuais */
export const jaTem = (doc, novos, atuais) => Object.entries(novos).every(([id, v]) => { const c = campoDe(doc, id); return JSON.stringify(valorParaComparar(c, v) ?? null) === JSON.stringify(valorParaComparar(c, atuais[id]) ?? null); });

/**
 * Os valores da linha como o registro os guarda, e o que a conferência do Studio diz deles.
 * @param {any} doc @param {Record<string, any>} lidos o que a planilha trouxe, por código do campo @param {{ grupos: Grupos, hoje: string, agora: string, fuso: string, usuario: { id: string, rotulo: string } }} ctx
 * @returns {{ valores: Record<string, any>, erros: Array<{ campo: string|null, mensagem: string }>, avisos: string[] }}
 */
export const linhaDoStudio = (doc, lidos, ctx) => {
  const campos = camposVivos(doc);
  const { valores, erros } = valoresLidos(doc, lidos, ctx.fuso);
  /** @type {Record<string, any>} */ const copias = {};
  for (const c of campos) if (c.copiado_de) copias[c.id] = lidos[c.copiado_de.vinculo]?.dados?.[c.copiado_de.dado] ?? null;
  const r = prepararRegistro(doc, valores, { grupos: ctx.grupos, anteriores: null, hoje: ctx.hoje, agora: ctx.agora, usuario: ctx.usuario, copias });
  erros.push(...semONome(doc, r.erros));
  const avisos = r.avisos.map((a) => a.mensagem);
  // O que a gravação joga fora ou preenche sozinha, a pessoa fica sabendo antes; e a repetição se confere pelo que fica gravado.
  for (const c of campos) {
    if (r.ocultos.includes(c.id)) { if (!vazio(valores[c.id])) avisos.push(`${c.rotulo}: não vale para esta linha e fica de fora`); delete valores[c.id]; } else if (vazio(valores[c.id]) && DO_DIA.includes(c.padrao) && preenche(c, ctx.grupos)) avisos.push(`${c.rotulo}: em branco na planilha, fica ${c.padrao === 'hoje' ? 'a data' : 'a hora'} da importação`);
  }
  return { valores, erros, avisos };
};

/** O valor em forma única: serve para comparar o que veio da planilha com o que já está gravado. @param {Campo} c @param {any} v */
export const valorParaComparar = (c, v) => {
  const lido = lerValor(c, v);
  const x = lido.ok ? lido.valor : v;
  return tipoDe(c.tipo)?.base === 'vinculo' ? [x].flat().map((/** @type {any} */ i) => i?.id).sort() : x;
};
