/**
 * MAK Studio — um módulo criado visto de fora: fonte de dados para relatório, indicador, automação e IA, e os fatos que
 * ele produz. Os campos saem no formato do motor comum e já sem os que a pessoa não vê.
 */

import { lerGrandeza, unidadeCanonica } from '../plataforma/index.js';
import { podeVerCampo } from './acesso.js';
import { camposVivos } from './definicao.js';
import { campoNoMotor, valoresNoMotor } from './motor.js';
import { comEtapa, textoDoValor } from './registro.js';
import { NAO_SE_SOMAM, campoCalculado, grandezaDoCampo, tipoDe, unidadeDoCampo } from './tipos.js';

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
/** Os valores dessas colunas. @param {any} documento @param {Record<string, any>|null|undefined} valores @param {import('./acesso.js').GruposDaPessoa} grupos @param {(instante: string) => string} [diaDe] */
export const valoresDasColunas = (documento, valores, grupos, diaDe = (v) => v.slice(0, 10)) => {
  const campos = camposDeFora(documento, grupos);
  return {
    ...Object.fromEntries(campos.filter(temHora).map((c) => [`${c.id}_dia`, oDia(valores?.[c.id], diaDe)])), ...valoresNoMotor(campos, valores ?? {}),
    ...Object.fromEntries(campos.filter(temNome).map((c) => [`${c.id}_nome`, textoDoValor(c, valores?.[c.id]) || null])),
  };
};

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
/** Uma linha da fonte. @param {any} documento @param {any} registro @param {import('./acesso.js').GruposDaPessoa} grupos @param {(instante: string) => string} [diaDe] o dia de um instante na fazenda */
export const linhaDaFonte = (documento, registro, grupos, diaDe = (v) => v.slice(0, 10)) => {
  const doRegistro = (/** @type {string} */ id) => (id === 'registro' ? registro.id : id === 'situacao' ? SITUACAO[registro.situacao] : id.endsWith('_dia') ? oDia(registro[id.slice(0, -4)], diaDe) : registro[id]) ?? null;
  return {
    ...Object.fromEntries(DO_REGISTRO.map(({ id }) => [id, doRegistro(id)])),
    ...valoresDasColunas(documento, comEtapa(documento, registro.valores), grupos, diaDe),
  };
};
