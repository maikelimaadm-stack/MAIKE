/**
 * MAK Studio — um módulo criado visto de fora: fonte de dados para relatório, indicador, automação e IA, e os fatos que
 * ele produz. Os campos saem no formato do motor comum e já sem os que a pessoa não vê.
 */

import { lerGrandeza, unidadeCanonica } from '../plataforma/index.js';
import { podeVerCampo } from './acesso.js';
import { camposVivos } from './definicao.js';
import { campoNoMotor, valoresNoMotor } from './motor.js';
import { textoDoValor } from './registro.js';
import { grandezaDoCampo, tipoDe, unidadeDoCampo } from './tipos.js';

/** Fatos fixos, iguais para todo módulo: o módulo vai como filtro, não no nome. */
export const EVENTOS_DO_STUDIO = Object.freeze({
  criar: 'studio.registro.criado', alterar: 'studio.registro.alterado', confirmar: 'studio.registro.confirmado', aprovar: 'studio.registro.confirmado',
  pedir_aprovacao: 'studio.registro.aguardando_aprovacao', recusar: 'studio.registro.recusado', cancelar: 'studio.registro.cancelado', excluir: 'studio.registro.excluido',
});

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
  { id: 'situacao', nome: 'Situação', tipo: 'opcao', opcoes: Object.values(SITUACAO).filter((s) => s !== SITUACAO.cancelado) },
  { id: 'criado_em', nome: 'Criado em, com a hora', tipo: 'instante' }, { id: 'criado_em_dia', nome: 'Criado em', tipo: 'data' },
  { id: 'alterado_em', nome: 'Alterado em, com a hora', tipo: 'instante' }, { id: 'alterado_em_dia', nome: 'Alterado em', tipo: 'data' },
]);

/** A unidade como o motor a escreve (m³ → m3); número puro, como o percentual, não leva unidade. @param {Record<string, any>} c */
const medida = (c) => {
  const [grandeza, unidade] = [grandezaDoCampo(c), unidadeDoCampo(c)];
  return typeof grandeza === 'string' && unidade ? { unidade: unidadeCanonica(lerGrandeza(grandeza, unidade)) } : {};
};

/** Data com hora também vira o dia da fazenda: é por dia que se filtra, se agrupa e se escolhe o período. @param {Record<string, any>} c */
const temHora = (c) => campoNoMotor(c)?.tipo === 'instante';
/** O dia do fato: a primeira data obrigatória que a pessoa vê. Sem ela, a fonte é uma lista. @param {any} def @param {import('./acesso.js').GruposDaPessoa} grupos */
export const dataDoFato = (def, grupos) => camposDeFora(def, grupos).find((c) => tipoDe(c.tipo)?.base === 'data' && c.obrigatorio === true && c.visivel_se === undefined)?.id ?? null;
/** A data que o período usa quando ninguém escolhe outra: a do fato, a primeira que houver, ou o dia em que o registro nasceu. @param {any} def @param {import('./acesso.js').GruposDaPessoa} grupos */
const dataDoPeriodo = (def, grupos) => {
  const campos = camposDeFora(def, grupos);
  const comHora = campos.find(temHora);
  return dataDoFato(def, grupos) ?? campos.find((c) => tipoDe(c.tipo)?.base === 'data')?.id ?? (comHora ? `${comHora.id}_dia` : 'criado_em_dia');
};

/**
 * O módulo como fonte, já sem o que a pessoa não vê. `cadastros`: os códigos que o sistema aceita como recorte. O período é
 * sempre livre: a data que deixa de ser obrigatória no módulo não pode derrubar o relatório nem a automação já montados.
 * @param {{ id: string, versao: number, documento: any }} modulo @param {import('./acesso.js').GruposDaPessoa} grupos @param {readonly string[]} [cadastros]
 */
export const fonteDoModulo = ({ id, versao, documento }, grupos, cadastros = []) => {
  return {
    id: `studio.${id}`, modulo: 'studio', nome: documento.nome_plural ?? documento.nome, versao, natureza: dataDoFato(documento, grupos) ? 'fato' : 'cadastro', data: dataDoPeriodo(documento, grupos), periodo_livre: true, chave: ['registro'],
    descricao: documento.descricao || `Registros do módulo ${documento.nome}, sem os cancelados.`,
    campos: [...camposDeFora(documento, grupos).flatMap((c) => {
      const base = { id: c.id, nome: c.rotulo, .../** @type {any} */ (campoNoMotor(c)), ...medida(c), ...(['formula', 'totalizador'].includes(c.tipo) ? { calculado: true } : {}), ...(cadastros.includes(c.alvo) ? { cadastro: c.alvo } : {}) };
      if (temHora(c)) return [base, { id: `${c.id}_dia`, nome: `${c.rotulo} (dia)`, tipo: 'data' }];
      if (!temNome(c)) return [base];
      const nomes = [...new Set((c.opcoes ?? []).map((/** @type {any} */ o) => o.rotulo))];
      return [{ ...base, nome: `${c.rotulo} (código)`, interno: true }, { id: `${c.id}_nome`, nome: c.rotulo, ...(nomes.length ? { tipo: 'opcao', opcoes: nomes } : { tipo: 'texto' }) }];
    }), ...DO_REGISTRO],
  };
};

/** Uma linha da fonte. @param {any} documento @param {any} registro @param {import('./acesso.js').GruposDaPessoa} grupos @param {(instante: string) => string} [diaDe] o dia de um instante na fazenda */
export const linhaDaFonte = (documento, registro, grupos, diaDe = (v) => v.slice(0, 10)) => {
  const campos = camposDeFora(documento, grupos);
  const dia = (/** @type {any} */ v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? diaDe(v) : null);
  const doRegistro = (/** @type {string} */ id) => (id === 'registro' ? registro.id : id === 'situacao' ? SITUACAO[registro.situacao] : id.endsWith('_dia') ? dia(registro[id.slice(0, -4)]) : registro[id]) ?? null;
  return {
    ...Object.fromEntries(DO_REGISTRO.map(({ id }) => [id, doRegistro(id)])), ...valoresNoMotor(campos, registro.valores),
    ...Object.fromEntries(campos.filter(temHora).map((c) => [`${c.id}_dia`, dia(registro.valores?.[c.id])])),
    ...Object.fromEntries(campos.filter(temNome).map((c) => [`${c.id}_nome`, textoDoValor(c, registro.valores?.[c.id]) || null])),
  };
};
