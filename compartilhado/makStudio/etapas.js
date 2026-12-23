/**
 * MAK Studio — passar um registro de uma etapa do processo para outra (D-PROD-785).
 *
 * A etapa é o valor de um campo de escolha do módulo, e não a situação do registro: confirmar, aprovar e cancelar seguem
 * à parte. Passar troca só esse valor, mesmo num registro confirmado; o que foi lançado não muda. A mesma função roda no
 * aparelho, para responder na hora, e no servidor, que é quem decide.
 */

import { podeEditarCampo, podeVerCampo } from './acesso.js';
import { ACOES_DA_PASSAGEM, campoDe, camposVivos, etapasDe } from './definicao.js';
import { contaDoCampo, motorDe } from './motor.js';
import { avisoServe, prepararRegistro } from './registro.js';
import { SITUACOES_DA_ACAO } from './tela.js';
import { campoAutomatico, vazio } from './tipos.js';

/** @typedef {{ situacao: string, valores: Record<string, any> }} Registro */

/** Em que etapa o registro está. O que é de antes das etapas está na primeira. @param {Record<string, any>} def @param {Record<string, any>} [valores] @returns {string|null} */
export const etapaDoRegistro = (def, valores) => { const e = etapasDe(def); return e && (valores?.[e.campo] ?? e.inicial); };

/**
 * A passagem como foi montada; `null` = não se passa por aqui. Da etapa desligada a que nenhuma passagem dá saída se vai para
 * qualquer outra: o registro ficaria preso nela. @param {NonNullable<ReturnType<typeof etapasDe>>} e @param {Record<string, any>} campo @param {string|null} de @param {string} para
 */
const passagemDe = (e, campo, de, para) => {
  if (de === para || e.fim.includes(String(de))) return null;
  const montada = e.passagens?.find((p) => p.de === de && p.para === para);
  const livre = !e.passagens || (!e.passagens.some((p) => p.de === de) && campo.opcoes?.find((/** @type {any} */ o) => o.id === de)?.inativa === true);
  return montada ?? (livre ? { de: String(de), para } : null);
};
/** Quem foi escolhido para a passagem: um grupo ou uma ação do módulo; sem dizer, quem altera. @param {{ acao?: string, grupo?: string }} p @param {readonly string[]} acoes @param {import('./acesso.js').GruposDaPessoa} grupos */
const podePassar = (p, acoes, grupos) => (p.grupo ? grupos === null || grupos[p.grupo] === 'editar' : acoes.includes(p.acao ?? ACOES_DA_PASSAGEM[0]));

/**
 * Para que etapas esta pessoa pode passar o registro agora. A condição não entra na conta: a tela mostra a etapa, e quem
 * tenta fica sabendo o que falta.
 * @param {Record<string, any>} def @param {Registro|null} registro @param {{ acoes: readonly string[], grupos: import('./acesso.js').GruposDaPessoa }} pessoa
 * @returns {Array<{ id: string, rotulo: string, cor?: string }>}
 */
export const passagensPossiveis = (def, registro, { acoes, grupos }) => {
  const e = etapasDe(def);
  const campo = e && campoDe(def, e.campo);
  if (!e || !campo || !registro || campo.oculto === true || !podeEditarCampo(campo, grupos) || !SITUACOES_DA_ACAO.passar.includes(registro.situacao)) return [];
  const de = etapaDoRegistro(def, registro.valores);
  return (campo.opcoes ?? []).filter((/** @type {any} */ o) => { const p = o.inativa === true ? null : passagemDe(e, campo, de, o.id); return p && podePassar(p, acoes, grupos); });
};

/**
 * @param {Record<string, any>} def a definição de hoje @param {Registro} registro @param {unknown} para
 * @param {import('./registro.js').ContextoDoRegistro & { acoes: readonly string[] }} ctx
 * @returns {{ ok: true, valores: Record<string, any>, avisos: import('./registro.js').Falha[] } | { ok: false, codigo: string, mensagem: string, detalhes: Record<string, any> }}
 */
export const passarDeEtapa = (def, registro, para, { acoes, ...ctx }) => {
  const nao = (/** @type {string} */ codigo, /** @type {string} */ mensagem, /** @type {Record<string, any>} */ detalhes = {}) => /** @type {const} */ ({ ok: false, codigo, mensagem, detalhes });
  const e = etapasDe(def);
  const campo = e && campoDe(def, e.campo);
  if (!e || !campo) return nao('sem_etapas', 'este módulo não tem etapas');
  const [grupos, de] = [ctx.grupos ?? null, etapaDoRegistro(def, registro.valores)];
  // Quem não vê a etapa recebe sempre a mesma resposta: qualquer outra diria em qual o registro está.
  if (!podeVerCampo(campo, grupos)) return nao('sem_permissao_etapa', 'você não pode passar este registro de etapa');
  const nome = (/** @type {any} */ id) => campo.opcoes?.find((/** @type {any} */ o) => o.id === id)?.rotulo ?? '';
  const passo = { de, para };
  if (!campo.opcoes?.some((/** @type {any} */ o) => o.id === para && o.inativa !== true)) return nao('etapa_desconhecida', 'essa etapa não existe mais neste módulo');
  if (de === para) return nao('mesma_etapa', `o registro já está em "${nome(para)}"`, passo);
  const p = passagemDe(e, campo, de, String(para));
  if (!p) return nao('passagem_nao_permitida', `neste módulo não se passa de "${nome(de)}" para "${nome(para)}"`, passo);
  if (!podeEditarCampo(campo, grupos) || !podePassar(p, acoes, grupos)) return nao('sem_permissao_etapa', `você não pode passar de "${nome(de)}" para "${nome(para)}"`, passo);

  const campos = camposVivos(def);
  const motor = motorDe(campos, { hoje: ctx.hoje });
  // Condição sobre campo que esta pessoa não vê: aqui não há como saber, e quem responde é o servidor.
  const daqui = (/** @type {any} */ quando) => !motor.conferirCondicao(quando).dependencias.some((d) => campoDe(def, d)?.oculto === true);
  const antes = { ...registro.valores, [e.campo]: de };
  if (p.quando !== undefined && daqui(p.quando) && !motor.vale(p.quando, antes)) return nao('condicao_da_etapa', `falta uma condição para passar para "${nome(para)}"`, passo);

  const valores = { ...registro.valores, [e.campo]: para };
  // Enquanto o registro está aberto, a conta que depende da etapa acompanha; confirmado, nada além da etapa muda.
  if (SITUACOES_DA_ACAO.alterar.includes(registro.situacao)) {
    const r = prepararRegistro(def, {}, { ...ctx, grupos: null, anteriores: valores, copias: {} });
    // A conta que tinha valor e deixa de fechar não se perde em silêncio.
    const semConta = r.erros.find((f) => f.codigo === 'conta' && f.campo && !vazio(registro.valores[f.campo]));
    if (semConta) return nao('registro_invalido', semConta.mensagem, { erros: [semConta] });
    for (const c of campos) if (contaDoCampo(c) && c.oculto !== true) valores[c.id] = r.valores[c.id];
  }
  /** @type {import('./registro.js').Falha[]} */ const avisos = [];
  // O que passou a ser obrigatório por causa da etapa. Só impede quem ainda pode preencher; senão, passa e avisa.
  const cobra = (/** @type {any} */ c, /** @type {any} */ v) => (c.visivel_se === undefined || motor.vale(c.visivel_se, v)) && (c.obrigatorio === true || (c.obrigatorio_se !== undefined && motor.vale(c.obrigatorio_se, v)));
  /** @type {import('./registro.js').Falha[]} */ const faltam = [];
  for (const c of campos) {
    if (campoAutomatico(c) || c.copiado_de || c.visivel === false || c.oculto === true || !podeVerCampo(c, grupos) || !vazio(valores[c.id]) || !cobra(c, valores) || cobra(c, antes)) continue;
    const jaAparecia = c.visivel_se === undefined || motor.vale(c.visivel_se, antes);
    (jaAparecia && c.somente_leitura !== true && podeEditarCampo(c, grupos) && SITUACOES_DA_ACAO.alterar.includes(registro.situacao) ? faltam : avisos).push({ campo: c.id, codigo: 'obrigatorio', mensagem: `${c.rotulo} é obrigatório` });
  }
  if (faltam.length) return nao('registro_invalido', faltam[0].mensagem, { erros: faltam });
  for (const regra of def.regras ?? []) {
    // Só a regra que passa a valer por causa da etapa nova: a que já valia não é desta passagem.
    if (!daqui(regra.quando) || !motor.vale(regra.quando, valores) || motor.vale(regra.quando, antes)) continue;
    const falha = { campo: regra.campo ?? null, codigo: `regra:${regra.id}`, mensagem: regra.mensagem };
    if (regra.entao !== 'recusar' && !avisoServe(def, motor, regra.quando, grupos)) continue;
    if (regra.entao === 'recusar') return nao('registro_invalido', regra.mensagem, { erros: [falha] });
    avisos.push(falha);
  }
  return { ok: true, valores, avisos };
};
