/**
 * MAK Studio — um módulo criado visto de fora: fonte de dados para relatório, indicador, automação e IA, e os fatos que
 * ele produz. Os campos saem no formato do motor comum e já sem os que a pessoa não vê.
 */

import { lerGrandeza, somarDias, unidadeCanonica } from '../plataforma/index.js';
import { podeVerCampo } from './acesso.js';
import { campoIndexado, camposVivos, etapasDe } from './definicao.js';
import { campoNoMotor, valorNoMotor } from './motor.js';
import { textoDoValor } from './registro.js';
import { NAO_SE_SOMAM, campoCalculado, grandezaDoCampo, tipoDe, unidadeDoCampo, vazio } from './tipos.js';

/** Fatos fixos, iguais para todo módulo: o módulo vai como filtro, não no nome. */
export const EVENTOS_DO_STUDIO = Object.freeze({
  criar: 'studio.registro.criado', alterar: 'studio.registro.alterado', confirmar: 'studio.registro.confirmado', aprovar: 'studio.registro.confirmado',
  pedir_aprovacao: 'studio.registro.aguardando_aprovacao', recusar: 'studio.registro.recusado', cancelar: 'studio.registro.cancelado', excluir: 'studio.registro.excluido', passar: 'studio.registro.mudou_de_etapa',
});

/**
 * O que acontece com os registros de um módulo, para uma automação reagir: um fato por passo do registro e um por campo de
 * escolha que muda (a situação, a etapa, o responsável). O id leva o módulo e, no fim, o passo ou `mudou.<campo>`.
 * `desfaz`: depois dele o registro não está mais na lista.
 * @param {string} id @param {any} documento @param {import('./acesso.js').GruposDaPessoa} grupos
 * @returns {Array<{ tipo: string, nome: string, passo: string, campo?: string, desfaz?: boolean }>}
 */
export const fatosDoModulo = (id, documento, grupos) => {
  const { confirmacao, aprovacao } = documento.fluxo ?? {};
  const passo = (/** @type {string} */ p, /** @type {string} */ nome, /** @type {object} */ mais = {}) => ({ tipo: `studio.${id}.${p}`, nome, passo: p, ...mais });
  return [
    passo('criado', 'novo registro'), passo('alterado', 'registro alterado'),
    ...(confirmacao === true ? [passo('confirmado', 'registro confirmado'), passo('cancelado', 'registro cancelado')] : []),
    ...(aprovacao ? [passo('aguardando_aprovacao', 'registro espera aprovação'), passo('recusado', 'registro recusado')] : []),
    passo('excluido', 'registro excluído', { desfaz: true }),
    ...camposDeFora(documento, grupos).filter((c) => ['opcao', 'vinculo', 'logico'].includes(String(tipoDe(c.tipo)?.base)))
      .map((c) => ({ tipo: `studio.${id}.mudou.${c.id}`, nome: `mudou ${c.rotulo}`, passo: 'mudou', campo: c.rotulo })),
  ];
};

/** Dado pessoal aparece no formulário para quem pode, mas não entra em relatório, automação nem IA: nem pelo tipo do campo, nem pelo nome dele. */
const PESSOAIS = new Set(['telefone', 'email']);
const NOME_PESSOAL = /(^|_)(cpf|cnpj|rg|senha|token|telefone|celular|email|e_mail|endereco|data_nascimento|chassi|renavam|cliente_id|operation_id)($|_)/;
/** O que sai para fora: um valor por registro (itens, fotos e várias escolhas não são uma coluna). @param {any} def @param {import('./acesso.js').GruposDaPessoa} grupos */
const camposDeFora = (def, grupos) => camposVivos(def).filter((c) => {
  const m = campoNoMotor(c);
  return m && m.tipo !== 'tabela' && c.tipo !== 'numero_automatico' && c.relatorio !== false && !PESSOAIS.has(c.tipo) && !NOME_PESSOAL.test(c.id) && podeVerCampo(c, grupos);
});
/** Escolha e cadastro saem como código e como nome: para filtrar por um e mostrar o outro. @param {Record<string, any>} c */
const temNome = (c) => ['vinculo', 'opcao'].includes(String(tipoDe(c.tipo)?.base));

/** Em palavras, porque é assim que a pessoa lê no relatório e no aviso, e escolhe na condição. */
const SITUACAO = Object.freeze(/** @type {Record<string, string>} */ ({ aberto: 'Aberto', aguardando_aprovacao: 'Espera aprovação', recusado: 'Recusado', confirmado: 'Confirmado', cancelado: 'Cancelado' }));
/** `interno`: o código que o sistema usa para ligar uma coisa a outra; quem monta na tela não o vê. */
const DO_REGISTRO = Object.freeze([
  { id: 'registro', nome: 'Código do registro', tipo: 'texto', interno: true }, { id: 'numero', nome: 'Número', tipo: 'inteiro' },
  { id: 'situacao', nome: 'Situação', tipo: 'opcao', opcoes: Object.values(SITUACAO).filter((s) => s !== SITUACAO.cancelado), opcoes_da_pessoa: true },
  { id: 'criado_em', nome: 'Criado em, com a hora', tipo: 'instante' }, { id: 'criado_em_dia', nome: 'Criado em', tipo: 'data' },
  { id: 'alterado_em', nome: 'Alterado em, com a hora', tipo: 'instante' }, { id: 'alterado_em_dia', nome: 'Alterado em', tipo: 'data' },
]);

/** A unidade como o motor a escreve (m³ → m3); número puro, como o percentual, não leva unidade. @param {Record<string, any>} c */
const medida = (c) => {
  const [grandeza, unidade] = [grandezaDoCampo(c), unidadeDoCampo(c)];
  return typeof grandeza === 'string' && unidade ? { unidade: unidadeCanonica(lerGrandeza(grandeza, unidade)) } : {};
};

/** A unidade que é só um nome (a quantidade em L, em sacas) não entra na conta, e sem ela o número não diz de quê: vai no nome da coluna. @param {Record<string, any>} c */
const nomeComUnidade = (c) => (c.unidade && !grandezaDoCampo(c) && !String(c.rotulo).toLowerCase().includes(`(${String(c.unidade).toLowerCase()})`) ? `${c.rotulo} (${c.unidade})` : c.rotulo);

/** As opções já são o que a pessoa escreveu: não são código para traduzir. */
const DA_PESSOA = Object.freeze({ opcoes_da_pessoa: true });
/** Data com hora também vira o dia da fazenda: é por dia que se filtra, se agrupa e se escolhe o período. @param {Record<string, any>} c */
const temHora = (c) => campoNoMotor(c)?.tipo === 'instante';
/** O dia do fato: a primeira data obrigatória que a pessoa vê. Sem ela, a fonte é uma lista. @param {any} def @param {import('./acesso.js').GruposDaPessoa} grupos */
export const dataDoFato = (def, grupos) => camposDeFora(def, grupos).find((c) => tipoDe(c.tipo)?.base === 'data' && c.obrigatorio === true && c.visivel_se === undefined)?.id ?? null;

/**
 * Os campos criados na forma de colunas. `leitura`: horímetro, km e percentual, que ninguém soma. `alvo`: a coluna é o código de um cadastro ou de um registro de outro módulo.
 * @param {any} documento @param {import('./acesso.js').GruposDaPessoa} grupos @param {readonly string[]} [cadastros] @returns {any[]}
 */
export const colunasDosCampos = (documento, grupos, cadastros = []) => {
  const ids = new Set(camposVivos(documento).map((c) => c.id));
  return camposDeFora(documento, grupos).flatMap((c) => {
    const base = { id: c.id, nome: nomeComUnidade(c), .../** @type {any} */ (campoNoMotor(c, documento.campos)), ...medida(c), ...(campoCalculado(c) ? { calculado: true } : {}), ...(NAO_SE_SOMAM.includes(c.tipo) ? { leitura: true } : {}), ...(cadastros.includes(c.alvo) ? { cadastro: c.alvo } : {}), ...(c.opcoes ? DA_PESSOA : {}) };
    if (temHora(c)) return ids.has(`${c.id}_dia`) ? [base] : [base, { id: `${c.id}_dia`, nome: `${c.rotulo} (dia)`, tipo: 'data' }];
    if (!temNome(c)) return [base];
    const nomes = [...new Set((c.opcoes ?? []).map((/** @type {any} */ o) => o.rotulo))];
    return [{ ...base, nome: `${c.rotulo} (código)`, interno: true, ...(c.alvo ? { alvo: c.alvo, rotulo: c.rotulo } : {}) }, { id: `${c.id}_nome`, nome: c.rotulo, ...(nomes.length ? { tipo: 'opcao', opcoes: nomes, ...DA_PESSOA } : { tipo: 'texto' }) }];
  });
};
/** O dia de um instante guardado; o que não é data não tem dia. @param {any} v @param {(instante: string) => string} diaDe */
const oDia = (v, diaDe) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? diaDe(v) : null);
/**
 * Como se lê cada uma dessas colunas. A lista de campos se resolve uma vez, e não a cada registro: um relatório lê milhares (D-PROD-867).
 * @param {any} documento @param {import('./acesso.js').GruposDaPessoa} grupos @param {(instante: string) => string} diaDe @returns {Array<[string, (valores: Record<string, any>|null|undefined) => any]>}
 */
const leiturasDasColunas = (documento, grupos, diaDe) => {
  const campos = camposDeFora(documento, grupos);
  return [
    ...campos.filter(temHora).map((c) => /** @type {[string, any]} */ ([`${c.id}_dia`, (/** @type {any} */ v) => oDia(v?.[c.id], diaDe)])),
    ...campos.map((c) => /** @type {[string, any]} */ ([c.id, (/** @type {any} */ v) => valorNoMotor(c, v?.[c.id])])),
    ...campos.filter(temNome).map((c) => /** @type {[string, any]} */ ([`${c.id}_nome`, (/** @type {any} */ v) => textoDoValor(c, v?.[c.id]) || null])),
  ];
};
/** Os valores dessas colunas. @param {any} documento @param {Record<string, any>|null|undefined} valores @param {import('./acesso.js').GruposDaPessoa} grupos @param {(instante: string) => string} [diaDe] */
export const valoresDasColunas = (documento, valores, grupos, diaDe = (v) => v.slice(0, 10)) => Object.fromEntries(leiturasDasColunas(documento, grupos, diaDe).map(([id, ler]) => [id, ler(valores)]));

/**
 * O módulo como fonte, já sem o que a pessoa não vê. `cadastros`: os códigos que o sistema aceita como recorte.
 * O período é livre e pode usar qualquer data (`periodo.campo`): assim, a data que deixa de ser obrigatória no módulo não
 * derruba o que já foi montado. Sem escolha, vale a obrigatória do MÓDULO, a mesma para todos: quem não a vê é recusado, nunca
 * recebe o período por outra data em silêncio.
 * @param {{ id: string, versao: number, documento: any }} modulo @param {import('./acesso.js').GruposDaPessoa} grupos @param {readonly string[]} [cadastros]
 */
export const fonteDoModulo = ({ id, versao, documento }, grupos, cadastros = []) => {
  const daData = dataDoFato(documento, null);
  const data = camposDeFora(documento, grupos).some((c) => c.id === daData) ? daData : null;
  return {
    id: `studio.${id}`, modulo: 'studio', nome: documento.nome_plural ?? documento.nome, versao, natureza: data ? 'fato' : 'cadastro', ...(data ? { data } : {}), periodo_livre: true, chave: ['registro'],
    descricao: documento.descricao || `Registros do módulo ${documento.nome}, sem os cancelados.`,
    campos: [...colunasDosCampos(documento, grupos, cadastros), ...DO_REGISTRO],
  };
};

/**
 * O dia de um registro na data do período, sem montar a linha inteira: a leitura descarta por ele antes.
 * @param {any} documento @param {any} registro @param {string} campo @param {(instante: string) => string} diaDe
 */
export const diaDoRegistro = (documento, registro, campo, diaDe) => {
  const proprio = documento.campos.some((/** @type {any} */ c) => c.id === campo);
  const v = proprio ? registro.valores?.[campo] : campo === 'criado_em_dia' ? registro.criado_em : campo === 'alterado_em_dia' ? registro.alterado_em : registro.valores?.[campo.replace(/_dia$/, '')];
  if (!v) return null;
  return proprio ? v : diaDe(v instanceof Date ? v.toISOString() : v);
};
/**
 * Quem monta as linhas da fonte. `so`: só estas colunas, porque o relatório usa duas ou três das vinte.
 * @param {any} documento @param {import('./acesso.js').GruposDaPessoa} grupos @param {(instante: string) => string} [diaDe] o dia de um instante na fazenda @param {ReadonlySet<string>|null} [so]
 * @returns {(registro: any) => Record<string, any>}
 */
export const leitorDasLinhas = (documento, grupos, diaDe = (v) => v.slice(0, 10), so = null) => {
  const doRegistro = (/** @type {string} */ id) => (/** @type {any} */ r) => (id === 'registro' ? r.id : id === 'situacao' ? SITUACAO[r.situacao] : id.endsWith('_dia') ? oDia(r[id.slice(0, -4)], diaDe) : r[id]) ?? null;
  const quer = (/** @type {[string, any]} */ [id]) => !so || so.has(id);
  const fixas = DO_REGISTRO.map(({ id }) => /** @type {[string, (r: any) => any]} */ ([id, doRegistro(id)])).filter(quer);
  const criadas = leiturasDasColunas(documento, grupos, diaDe).filter(quer);
  const etapa = etapasDe(documento);
  return (registro) => {
    /** @type {Record<string, any>} */
    const linha = {};
    for (const [id, ler] of fixas) linha[id] = ler(registro);
    const { valores } = registro;
    const comA = etapa && vazio(valores?.[etapa.campo]) ? { ...valores, [etapa.campo]: etapa.inicial } : valores;
    for (const [id, ler] of criadas) linha[id] = ler(comA);
    return linha;
  };
};
/** Uma linha da fonte. @param {any} documento @param {any} registro @param {import('./acesso.js').GruposDaPessoa} grupos @param {(instante: string) => string} [diaDe] */
export const linhaDaFonte = (documento, registro, grupos, diaDe) => leitorDasLinhas(documento, grupos, diaDe)(registro);

/** Situação e escolha comparam sem diferenciar maiúscula, como o motor de condições. */
const mesmoTexto = (/** @type {any} */ a, /** @type {any} */ b) => String(a).toLocaleLowerCase('pt-BR') === String(b).toLocaleLowerCase('pt-BR');
/** @typedef {{ campo_id: string, codigo?: string[], numero?: Record<string, string>, data?: Record<string, string> }} CorteNoIndice */
/** @typedef {{ situacao: string[] }|{ indice: CorteNoIndice }|{ e: Corte[] }|{ ou: Corte[] }} Corte */
/**
 * O que de uma condição o índice do módulo responde, para o banco trazer menos (D-PROD-867). Traz igual ou A MAIS; quem decide é o
 * motor. `null`: nada. Texto, "nao" e comparação entre campos ficam para o motor.
 * @param {any} documento @param {any} condicao @param {string} hoje @returns {Corte|null}
 */
export const corteDaCondicao = (documento, condicao, hoje) => {
  const ir = (/** @type {any} */ no) => corteDaCondicao(documento, no, hoje);
  if (!condicao || typeof condicao !== 'object') return null;
  if (Array.isArray(condicao.e)) { const e = condicao.e.map(ir).filter(Boolean); return e.length ? { e } : null; }
  if (Array.isArray(condicao.ou)) { const ou = condicao.ou.map(ir); return ou.length && ou.every(Boolean) ? { ou } : null; }
  const { campo: id, op, valor } = condicao;
  if (typeof id !== 'string') return null;
  const lista = op === 'igual' ? [valor] : op === 'em' && Array.isArray(valor) ? valor : null;
  const textos = lista?.every((/** @type {any} */ v) => typeof v === 'string') ? lista : null;
  const campo = camposVivos(documento).find((c) => c.id === id);
  if (!campo && id === 'situacao') return textos && { situacao: Object.keys(SITUACAO).filter((k) => textos.some((v) => mesmoTexto(SITUACAO[k], v))) };
  const daEscolha = campo ?? camposVivos(documento).find((c) => tipoDe(c.tipo)?.base === 'opcao' && `${c.id}_nome` === id);
  if (!daEscolha || !campoIndexado(daEscolha) || daEscolha.multiplo === true) return null;
  const base = tipoDe(daEscolha.tipo)?.base;
  const noIndice = (/** @type {Omit<CorteNoIndice, 'campo_id'>} */ x) => ({ indice: { campo_id: String(daEscolha.id), ...x } });
  if (base === 'opcao') return textos && noIndice({ codigo: [...new Set([...textos, ...(daEscolha.opcoes ?? []).filter((/** @type {any} */ o) => textos.some((v) => mesmoTexto(campo ? o.id : o.rotulo, v))).map((/** @type {any} */ o) => o.id)])] });
  if (base === 'vinculo') return textos && noIndice({ codigo: textos });
  if (base === 'logico') return op === 'igual' && typeof valor === 'boolean' ? noIndice({ codigo: [valor ? 'sim' : 'nao'] }) : null;
  if (base !== 'numero' && base !== 'data') return null;
  const constante = (/** @type {any} */ v) => {
    if (v && typeof v === 'object') return v.hoje === true && base === 'data' ? somarDias(hoje, v.dias ?? 0) : null;
    const s = typeof v === 'string' || Number.isInteger(v) ? String(v) : '';
    return (base === 'data' ? /^\d{4}-\d{2}-\d{2}$/ : /^-?\d{1,29}(\.\d{1,10})?$/).test(s) ? s : null;
  };
  // "Maior" também traz o igual: o motor tira.
  const lado = { igual: ['gte', 'lte'], maior: ['gte'], maior_igual: ['gte'], menor: ['lte'], menor_igual: ['lte'] }[String(op)];
  const pares = op === 'entre' && Array.isArray(valor) ? [['gte', constante(valor[0])], ['lte', constante(valor[1])]] : (lado ?? []).map((k) => [k, constante(valor)]);
  return pares.length && pares.every(([, v]) => v !== null) ? noIndice({ [base]: Object.fromEntries(pares) }) : null;
};
