/**
 * O lançamento que a automação deixa pronto num módulo criado (D-PROD-803). A pessoa confere e confirma; quem grava é o
 * comando de sempre dos registros, com a sessão dela e a conferência inteira do módulo.
 */
import { randomUUID } from 'node:crypto';

import { campoAutomatico, camposVivos, casasDoCampo, cortar, etapasDe, grandezaDoCampo, podeEditarCampo, podeVerCampo, textoDoValor, tipoDe, tituloDoRegistro, unidadeDoCampo, vazio } from '../../../../compartilhado/makStudio/index.js';
import { ErroPlataforma, lerGrandeza, unidadeCanonica } from '../../../../compartilhado/plataforma/index.js';
import { escreverDecimal, lerDecimal } from '../../../../compartilhado/plataforma/decimal.js';
import { CRIAR_REGISTRO, seLeDeUmaCelula } from './destinos/camposDoStudio.js';
import { lerCadastro } from './leituraCadastros.js';

const ESPECIE = Object.freeze(/** @type {Record<string, string>} */ ({ texto: 'texto', texto_longo: 'texto', numero: 'numero', data: 'data', logico: 'logico', opcao: 'opcao', vinculo: 'vinculo' }));
const baseDe = (/** @type {any} */ c) => String(tipoDe(c.tipo)?.base);
const preenche = (/** @type {any} */ c, /** @type {any} */ grupos) => !campoAutomatico(c) && !c.copiado_de && c.oculto !== true && c.visivel !== false && c.somente_leitura !== true && podeVerCampo(c, grupos) && podeEditarCampo(c, grupos);

/**
 * O que uma automação põe num registro deste módulo. `impede`: o campo obrigatório que só se preenche na tela.
 * @param {any} documento @param {import('../../../../compartilhado/makStudio/acesso.js').GruposDaPessoa} grupos
 * @returns {{ campos: Record<string, import('../../../../compartilhado/plataforma/automacoes/lancamento.js').CampoDoLancamento>, impede: string|null }}
 */
export const lancamentoDe = (documento, grupos) => {
  /** @type {Record<string, any>} */ const campos = {};
  /** @type {string|null} */ let impede = null;
  // Todo registro nasce na primeira etapa: pedir outra seria prometer o que a gravação não faz.
  const etapa = etapasDe(documento)?.campo;
  for (const c of camposVivos(documento)) {
    if (c.id === etapa) continue;
    const especie = ESPECIE[baseDe(c)];
    const falta = c.obrigatorio === true && vazio(c.padrao) && c.visivel_se === undefined;
    if (!especie || !preenche(c, grupos) || !seLeDeUmaCelula(c)) { if (falta && !campoAutomatico(c) && !c.copiado_de) impede ??= String(c.rotulo); continue; }
    // Escrita como a coluna do relatório: é com ela que se compara.
    const [grandeza, un] = [grandezaDoCampo(c), unidadeDoCampo(c)];
    const unidade = especie === 'numero' && typeof grandeza === 'string' && un ? unidadeCanonica(lerGrandeza(grandeza, un)) : null;
    campos[c.id] = {
      nome: String(c.rotulo), especie, obrigatorio: falta,
      ...(especie === 'numero' ? { casas: casasDoCampo(c) } : {}), ...(unidade ? { unidade } : {}), ...(especie === 'vinculo' ? { alvo: String(c.alvo) } : {}),
      ...(especie === 'opcao' ? { opcoes: (c.opcoes ?? []).filter((/** @type {any} */ o) => o.inativa !== true).map((/** @type {any} */ o) => ({ id: o.id, nome: o.rotulo })) } : {}),
      ...(vazio(c.padrao) ? {} : { automatico: typeof c.padrao === 'object' ? c.padrao.rotulo ?? '' : textoDoValor(c, c.padrao) || String(c.padrao) }),
    };
  }
  return { campos, impede };
};

/** Os módulos em que a pessoa pode lançar, nesta fazenda. @param {any} pessoa com `fontesCriadas` @returns {Map<string, { id: string, versao: number, documento: any, grupos: any, campos: Record<string, any>, impede: string|null }>} */
export const modulosParaLancar = (pessoa) => new Map((pessoa?.fontesCriadas ?? []).filter((/** @type {any} */ f) => f.lancar).map((/** @type {any} */ f) => [f.lancar.id, f.lancar]));

/** O que o campo aponta, com o nome de hoje; vazio quando não existe ou a pessoa não vê. @param {any} db @param {any} pessoa @param {any} c @param {string} id @param {string} empresa_id @returns {Promise<{ id: string, rotulo: string }>} */
export const nomeDoApontado = async (db, pessoa, c, id, empresa_id) => {
  const alvo = String(c.alvo);
  if (!alvo.startsWith('modulo:')) return { id, rotulo: (await lerCadastro(db, pessoa, alvo, id, empresa_id, { so_nome: c.so_nome === true }))?.rotulo ?? '' };
  const definicao_id = alvo.slice('modulo:'.length);
  const m = (pessoa.fontesCriadas ?? []).find((/** @type {any} */ f) => f.id === `studio.${definicao_id}`);
  const r = m?.documento ? await db.registroStudio.findFirst({ where: { cliente_id: pessoa.clienteId, empresa_id, definicao_id, id, ambiente: 'real', excluido_em: null }, select: { numero: true, valores: true } }) : null;
  return { id, rotulo: r ? tituloDoRegistro(m.documento, r.valores, r.numero) : '' };
};
/** O que veio dos dados, como o registro guarda: casas do campo, tamanho do texto, cadastro com o nome. O que veio vazio fica de fora. */
const comoGuarda = async (/** @type {any} */ db, /** @type {any} */ pessoa, /** @type {any} */ c, /** @type {any} */ v, /** @type {string} */ empresaId) => {
  if (v === null || v === undefined || v === '') return null;
  switch (ESPECIE[baseDe(c)]) {
    case 'numero': return escreverDecimal(lerDecimal(v), casasDoCampo(c));
    case 'texto': { const t = String(v).trim(); return cortar(t, Math.min(Number(c.max_caracteres) || Infinity, baseDe(c) === 'texto_longo' ? 4000 : 255)); }
    case 'vinculo': { const x = await nomeDoApontado(db, pessoa, c, typeof v === 'object' ? v.id : String(v), empresaId); return c.multiplo === true ? [x] : x; }
    default: return v;
  }
};

/** O corpo do comando que cria o registro. @param {any} db @param {any} pessoa @param {string} modulo_id @param {Record<string, any>} pedidos @param {string} empresaId @returns {Promise<Record<string, any>>} */
export const montarRegistro = async (db, pessoa, modulo_id, pedidos, empresaId) => {
  const m = modulosParaLancar(pessoa).get(modulo_id);
  if (!m) throw new ErroPlataforma('REGRA_NAO_VALE', 'quem publicou não pode mais lançar neste módulo');
  /** @type {Record<string, any>} */ const valores = {};
  for (const c of camposVivos(m.documento)) {
    if (!Object.hasOwn(m.campos, c.id) || !Object.hasOwn(pedidos, c.id)) continue;
    const v = await comoGuarda(db, pessoa, c, pedidos[c.id], empresaId);
    if (!vazio(v)) valores[c.id] = v;
  }
  return { modulo_id, versao_definicao: m.versao, registro_id: randomUUID(), valores };
};

/** Só decide quem lança naquele módulo e preenche todos os campos que vieram prontos. @param {any} p a proposta @param {ReturnType<typeof modulosParaLancar>} modulos */
export const podeDecidirRegistro = (p, modulos) => { const m = modulos.get(p.corpo?.modulo_id); return Boolean(m) && Object.keys(p.corpo.valores ?? {}).every((k) => Object.hasOwn(/** @type {any} */ (m).campos, k)); };
/** O registro escrito para a pessoa conferir. @param {any} corpo @param {ReturnType<typeof modulosParaLancar>} modulos */
export const registroEmLinhas = (corpo, modulos) => {
  const m = /** @type {any} */ (modulos.get(corpo.modulo_id));
  return {
    nome: String(m.documento.nome),
    // No histórico o módulo pode ter mudado: o campo que ela não vê fica de fora, e o resto continua.
    linhas: camposVivos(m.documento).filter((/** @type {any} */ c) => podeVerCampo(c, m.grupos) && !vazio(corpo.valores[c.id])).map((/** @type {any} */ c) => {
      const v = textoDoValor(c, corpo.valores[c.id]);
      return { rotulo: String(c.rotulo), valor: `${ESPECIE[baseDe(c)] === 'numero' ? v.replace('.', ',') : v}${unidadeDoCampo(c) && v ? ` ${unidadeDoCampo(c)}` : ''}` || 'não encontrado' };
    }),
  };
};
export { CRIAR_REGISTRO };
