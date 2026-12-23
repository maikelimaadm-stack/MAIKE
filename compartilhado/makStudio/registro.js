/**
 * MAK Studio — o registro de um módulo: conferir, completar e calcular.
 *
 * A mesma função roda no aparelho (para mostrar na hora, também sem internet) e no servidor (que é quem decide). A
 * entrada é um remendo: campo ausente fica como estava; campo com `null` é esvaziado. Valor calculado que vier de fora
 * é ignorado e refeito.
 */

import { ordenarDependencias } from '../plataforma/index.js';
import { podeEditarCampo, podeVerCampo } from './acesso.js';
import { ehObjeto, semAcento, iguais, textoEstavel } from './constantes.js';
import { campoDe, campoIndexado, camposVivos, dependenciasDosCampos } from './definicao.js';
import { contaDoCampo, motorDe, unidadeGuardada } from './motor.js';
import { campoAutomatico, casasDoCampo, lerValor, linhasDoIndice, naEscalaDoCampo, tipoDe, vazio } from './tipos.js';

/**
 * @typedef {{ campo: string|null, linha?: string, item?: string, codigo: string, mensagem: string }} Falha
 * @typedef {{ grupos?: import('./acesso.js').GruposDaPessoa, anteriores?: Record<string, any>|null,
 *   hoje: string, agora: string, horaAgora?: string, usuario?: { id: string, rotulo: string }|null, copias?: Record<string, any> }} ContextoDoRegistro
 */


/** @param {Record<string, any>} campo @param {ContextoDoRegistro} ctx */
const padraoDo = (campo, ctx) => {
  if (vazio(campo.padrao)) return null;
  if (campo.padrao === 'hoje') return ctx.hoje;
  if (campo.padrao === 'agora') return tipoDe(campo.tipo)?.base === 'hora' ? (ctx.horaAgora ?? null) : ctx.agora;
  if (campo.padrao === 'usuario_atual') return ctx.usuario ? { id: ctx.usuario.id, rotulo: ctx.usuario.rotulo } : null;
  const lido = lerValor(campo, campo.padrao);
  return lido.ok ? lido.valor : null;
};

/** Os valores com que um registro novo começa. @param {Record<string, any>} def @param {ContextoDoRegistro} ctx */
export const valoresIniciais = (def, ctx) => Object.fromEntries(camposVivos(def).filter((c) => !campoAutomatico(c)).map((c) => [c.id, padraoDo(c, ctx)]));

/**
 * Resolve um conjunto de campos (o registro, ou um item da lista): lê, esconde, calcula e cobra o obrigatório.
 * @param {Array<Record<string, any>>} campos @param {Record<string, any>} entrada @param {Record<string, any>} antes
 * @param {ContextoDoRegistro} ctx @param {{ novo: boolean, onde?: { campo: string, linha: string } }} o
 */
const resolver = (campos, entrada, antes, ctx, o) => {
  const motor = motorDe(campos, { hoje: ctx.hoje });
  const grupos = ctx.grupos === undefined ? null : ctx.grupos;
  /** @type {Falha[]} */ const erros = [];
  /** @type {Falha[]} */ const pendencias = [];
  /** @type {string[]} */ const ocultos = [];
  /** @param {Record<string, any>} c @param {string} codigo @param {string} mensagem @returns {Falha} */
  const falha = (c, codigo, mensagem) => (o.onde
    ? { campo: o.onde.campo, linha: o.onde.linha, item: c.id, codigo, mensagem: `${c.rotulo ?? c.id} ${mensagem}` }
    : { campo: c.id, codigo, mensagem: `${c.rotulo ?? c.id} ${mensagem}` });
  const porId = new Map(campos.map((c) => [c.id, c]));
  /** @type {Record<string, any>} */
  const v = {};

  // 1. O que a pessoa informou, conferido campo a campo.
  for (const c of campos) {
    const anterior = antes[c.id] ?? null;
    if (campoAutomatico(c)) { v[c.id] = c.tipo === 'numero_automatico' ? anterior : null; continue; }
    // O que se copia de um cadastro vem só de `copias` (passo 3): quem manda o valor não o muda.
    if (c.copiado_de && !o.onde) { v[c.id] = anterior; continue; }
    if (entrada[c.id] === undefined) { v[c.id] = o.novo ? padraoDo(c, ctx) : anterior; continue; }
    // Quem não vê o campo não o manda, nem com o mesmo valor: aceitar o valor certo seria um jeito de descobri-lo.
    if (!podeVerCampo(c, grupos) && !(o.novo && vazio(entrada[c.id]))) { erros.push(falha(c, 'sem_permissao_campo', 'não pode ser alterado por você')); v[c.id] = anterior; continue; }
    if (iguais(entrada[c.id], anterior) && !o.novo && c.tipo !== 'subtabela') { v[c.id] = anterior; continue; }
    if (!podeEditarCampo(c, grupos)) { erros.push(falha(c, 'sem_permissao_campo', 'não pode ser alterado por você')); v[c.id] = anterior; continue; }
    const lido = lerValor(c, entrada[c.id]);
    if (!lido.ok) { erros.push(falha(c, String(lido.codigo), String(lido.mensagem))); v[c.id] = anterior; continue; }
    if (c.somente_leitura === true && !iguais(lido.valor, o.novo ? padraoDo(c, ctx) : anterior)) { erros.push(falha(c, 'somente_leitura', 'não pode ser alterado')); v[c.id] = anterior; continue; }
    v[c.id] = lido.valor;
  }
  for (const [id, valor] of Object.entries(entrada)) {
    if (!porId.has(id) && !iguais(valor, antes[id])) erros.push({ campo: o.onde?.campo ?? id, ...(o.onde ? { linha: o.onde.linha, item: id } : {}), codigo: 'campo_desconhecido', mensagem: `${id} não existe neste módulo` });
  }

  // 2. Itens das listas, cada um com os próprios campos.
  for (const c of campos) {
    if (c.tipo !== 'subtabela' || !Array.isArray(v[c.id])) continue;
    const antigas = new Map((Array.isArray(antes[c.id]) ? antes[c.id] : []).map((/** @type {any} */ l) => [l.linha_id, l.valores]));
    const doItem = (c.campos ?? []).filter((/** @type {any} */ f) => f.aposentado !== true);
    v[c.id] = v[c.id].map((/** @type {any} */ l) => {
      const antiga = antigas.get(l.linha_id);
      const r = resolver(doItem, l.valores, antiga ?? {}, ctx, { novo: !antiga, onde: { campo: c.id, linha: l.linha_id } });
      erros.push(...r.erros);
      pendencias.push(...r.pendencias);
      return { linha_id: l.linha_id, valores: { ...(antiga ?? {}), ...r.valores } };
    });
  }

  // 3. Na ordem das dependências: aparece ou não, copia, calcula.
  for (const id of ordenarDependencias(dependenciasDosCampos(campos)).ordem) {
    const c = /** @type {Record<string, any>} */ (porId.get(id));
    if (c.oculto === true) { v[id] = antes[id] ?? null; continue; }
    if (c.visivel_se !== undefined && !motor.vale(c.visivel_se, v)) { v[id] = null; ocultos.push(id); continue; }
    if (c.copiado_de && ctx.copias && Object.hasOwn(ctx.copias, id) && !o.onde) v[id] = ctx.copias[id] ?? null;
    const conta = contaDoCampo(c);
    if (conta) {
      const r = motor.calcular(conta, v, casasDoCampo(c));
      if (!r.ok) erros.push(falha(c, 'conta', 'não pôde ser calculado'));
      v[id] = r.ok && !vazio(r.valor) ? naEscalaDoCampo(c, String(r.valor)) : null;
    }
  }

  // 4. Obrigatórios: quem não vê o campo não é cobrado, mas o registro fica com a pendência à vista.
  for (const c of campos) {
    if (campoAutomatico(c) || ocultos.includes(c.id) || !vazio(v[c.id])) continue;
    const cobra = c.obrigatorio === true || (c.obrigatorio_se !== undefined && motor.vale(c.obrigatorio_se, v));
    if (!cobra) continue;
    if (podeEditarCampo(c, grupos) && c.somente_leitura !== true && c.visivel !== false) {
      if (!erros.some((e) => e.campo === (o.onde?.campo ?? c.id) && (!o.onde || (e.linha === o.onde.linha && e.item === c.id)))) erros.push(falha(c, 'obrigatorio', 'é obrigatório'));
    } else pendencias.push(falha(c, 'obrigatorio', 'ficou sem preencher'));
  }
  return { valores: v, erros, pendencias, ocultos };
};

/**
 * @param {Record<string, any>} def @param {Record<string, any>} entrada @param {ContextoDoRegistro} ctx
 * @returns {{ ok: boolean, valores: Record<string, any>, erros: Falha[], avisos: Falha[], pendencias: Falha[], ocultos: string[], pedeAprovacao: boolean, soNoServidor: string[] }}
 */
export const prepararRegistro = (def, entrada, ctx) => {
  const antes = ehObjeto(ctx.anteriores) ? ctx.anteriores : {};
  const campos = camposVivos(def);
  const motor = motorDe(campos, { hoje: ctx.hoje });
  const r = resolver(campos, ehObjeto(entrada) ? entrada : {}, antes, ctx, { novo: !ctx.anteriores });
  // Regra que usa campo que esta pessoa não vê: aqui não há como saber o resultado; quem decide é o servidor.
  const ocultos = new Set(campos.filter((c) => c.oculto === true).map((c) => c.id));
  /** @type {string[]} */ const soNoServidor = [];
  /** @param {any} quando @param {string} nome */
  const vale = (quando, nome) => {
    if (ocultos.size && motor.conferirCondicao(quando).dependencias.some((d) => ocultos.has(d))) { soNoServidor.push(nome); return false; }
    return motor.vale(quando, r.valores);
  };
  // O que já estava gravado em campo aposentado continua gravado.
  const valores = { ...antes, ...r.valores };
  /** @type {Falha[]} */ const avisos = [];
  for (const regra of def.regras ?? []) {
    if (!vale(regra.quando, regra.id)) continue;
    (regra.entao === 'recusar' ? r.erros : avisos).push({ campo: regra.campo ?? null, codigo: `regra:${regra.id}`, mensagem: regra.mensagem });
  }
  const a = def.fluxo?.aprovacao;
  const pedeAprovacao = def.fluxo?.confirmacao === true && ehObjeto(a) && (a.sempre === true || (a.quando !== undefined && vale(a.quando, 'aprovacao')));
  return { ok: r.erros.length === 0, valores, erros: r.erros, avisos, pendencias: r.pendencias, ocultos: r.ocultos, pedeAprovacao, soNoServidor };
};

/**
 * O que a pessoa mandou em campo que `def` não a deixa editar. Serve à versão de HOJE quando o pedido cita uma antiga: a
 * restrição criada depois vale para ele também. Mandar o que já estava gravado, ou nada num registro novo, não é mudar, mas
 * só para quem vê o campo: para quem não vê, a resposta é a mesma com qualquer valor.
 * @param {Record<string, any>} def @param {Record<string, any>} entrada @param {Record<string, any>|null} antigos  `null` = registro novo
 * @param {import('./acesso.js').GruposDaPessoa} grupos @returns {Falha[]}
 */
export const mudancasSemPermissao = (def, entrada, antigos, grupos) => {
  const antes = antigos ?? {};
  /** @param {Record<string, any>} c @param {any} v @param {any} era @param {boolean} novo */
  const mudou = (c, v, era, novo) => v !== undefined && (podeVerCampo(c, grupos) ? !(vazio(v) && vazio(era)) && !iguais(v, era ?? null) : !(novo && vazio(v)));
  /** @param {Record<string, any>} c @param {Record<string, any>} onde @returns {Falha} */
  const falha = (c, onde) => ({ campo: c.id, ...onde, codigo: 'sem_permissao_campo', mensagem: `${c.rotulo ?? c.id} não pode ser alterado por você` });
  return camposVivos(def).flatMap((c) => {
    if (c.copiado_de || !mudou(c, entrada[c.id], antes[c.id], !antigos)) return [];
    if (!podeEditarCampo(c, grupos)) return [falha(c, {})];
    const presos = c.tipo === 'subtabela' ? (c.campos ?? []).filter((/** @type {any} */ f) => !podeEditarCampo(f, grupos)) : [];
    if (!presos.length) return [];
    const linhas = (/** @type {any} */ v) => (Array.isArray(v) ? v.filter(ehObjeto) : []);
    const eram = new Map(linhas(antes[c.id]).map((l) => [l.linha_id, l.valores]));
    return linhas(entrada[c.id]).flatMap((l) => presos.filter((/** @type {any} */ f) => mudou(f, l.valores?.[f.id], eram.get(l.linha_id)?.[f.id], !eram.has(l.linha_id))).map((/** @type {any} */ f) => falha(f, { campo: c.id, linha: l.linha_id, item: f.id })));
  });
};

/**
 * A versão de hoje, com os campos que a `antiga` ainda usava e que foram retirados depois: a restrição que o campo tinha ao
 * sair vale para quem chega com a versão antiga.
 * @param {Record<string, any>} hoje @param {Record<string, any>} antiga @returns {Record<string, any>}
 */
export const comRetirados = (hoje, antiga) => {
  const vivos = camposVivos(hoje);
  const retirados = camposVivos(antiga).filter((c) => !vivos.some((x) => x.id === c.id)).map((c) => ({ ...(campoDe(hoje, String(c.id)) ?? c), aposentado: false }));
  return { ...hoje, campos: [...vivos, ...retirados] };
};

/**
 * Dos campos `ids`, os que têm um valor que `def` não aceitaria hoje (fora do limite, opção que saiu), também dentro dos itens.
 * @param {Record<string, any>} def @param {Record<string, any>} valores @param {Iterable<string>} ids @returns {string[]}
 */
export const foraDaRegra = (def, valores, ids) => {
  const serve = (/** @type {Record<string, any>} */ c, /** @type {any} */ v) => campoAutomatico(c) || Boolean(c.copiado_de) || vazio(v) || (lerValor(c, v).ok
    && (c.tipo !== 'subtabela' || v.every((/** @type {any} */ l) => (c.campos ?? []).every((/** @type {any} */ f) => f.aposentado === true || serve(f, l.valores?.[f.id])))));
  const quais = new Set(ids);
  return camposVivos(def).filter((c) => quais.has(c.id) && !serve(c, valores[c.id])).map((c) => c.id);
};

/** O valor em texto simples, para título e busca. @param {Record<string, any>} campo @param {any} valor */
export const textoDoValor = (campo, valor) => {
  if (vazio(valor)) return '';
  const base = tipoDe(campo?.tipo)?.base;
  const daOpcao = (/** @type {any} */ id) => campo.opcoes?.find((/** @type {any} */ o) => o.id === id)?.rotulo ?? String(id);
  if (base === 'opcao') return daOpcao(valor);
  if (base === 'opcoes') return valor.map(daOpcao).join(', ');
  if (base === 'vinculo') return (Array.isArray(valor) ? valor : [valor]).map((v) => v?.rotulo ?? '').filter(Boolean).join(', ');
  if (base === 'logico') return valor ? 'Sim' : 'Não';
  if (base === 'data') return String(valor).split('-').reverse().join('/');
  if (['texto', 'texto_longo', 'numero', 'hora', 'sequencia'].includes(String(base))) return String(valor);
  return '';
};

/** @param {Record<string, any>} def @param {Record<string, any>} valores @param {number|null} [numero] */
export const tituloDoRegistro = (def, valores, numero = null) => {
  const partes = (def.titulo ?? []).map((/** @type {string} */ id) => {
    const c = camposVivos(def).find((x) => x.id === id);
    return c?.tipo === 'numero_automatico' ? (numero === null ? '' : String(numero)) : c ? textoDoValor(c, valores[id]) : '';
  }).filter(Boolean);
  return (partes.join(' · ') || (numero === null ? String(def.nome ?? '') : `${def.nome} ${numero}`)).slice(0, 200);
};

/** O texto em que a busca procura: nunca inclui campo de acesso restrito. @param {Record<string, any>} def @param {Record<string, any>} valores @param {number|null} [numero] */
export const buscaDoRegistro = (def, valores, numero = null) => semAcento([
  numero ?? '', ...camposVivos(def).filter((c) => c.pesquisa === true && podeVerCampo(c, {})).map((c) => textoDoValor(c, valores[c.id])),
].join(' ')).slice(0, 4000);

/** Todas as linhas de índice do registro. @param {Record<string, any>} def @param {Record<string, any>} valores */
export const indiceDoRegistro = (def, valores) => camposVivos(def)
  .filter(campoIndexado)
  .flatMap((c) => linhasDoIndice(c, valores[c.id]).map((l) => ({ campo_id: c.id, ...l })));

/**
 * O que decide título, busca e índice. Duas versões com a mesma assinatura guardam as três coisas igual: nada a refazer.
 * @param {Record<string, any>} def
 */
export const assinaturaDoIndice = (def) => textoEstavel([def.nome, def.titulo ?? [], camposVivos(def).filter((c) => campoIndexado(c) || c.pesquisa === true || (def.titulo ?? []).includes(c.id))
  .map((c) => [c.id, c.tipo, campoIndexado(c), c.pesquisa === true && podeVerCampo(c, {}), (c.opcoes ?? []).map((/** @type {any} */ o) => [o.id, o.rotulo])])]);

/**
 * O pedido que cada integração recebe deste registro (quem leva adiante é o servidor). `campos`: de onde saiu cada informação e a condição, que o
 * pedido também revela;
 * `unidades`: a medida das que têm uma.
 * @param {Record<string, any>} def @param {Record<string, any>} valores @param {{ hoje?: string }} [o]
 */
export const pedidosDeIntegracao = (def, valores, o = {}) => (def.integracoes ?? [])
  .filter((/** @type {any} */ x) => x.ativa !== false && (x.quando === undefined || motorDe(camposVivos(def), o).vale(x.quando, valores)))
  .map((/** @type {any} */ x) => ({
    integracao_id: x.id, tipo: x.tipo,
    pedido: Object.fromEntries(Object.entries(x.liga ?? {}).map(([nome, l]) => [nome, l.fixo !== undefined ? l.fixo : valorParaIntegrar(def, l.campo, valores)])),
    campos: [...new Set([...Object.values(x.liga ?? {}).map((l) => l.campo), ...(x.quando === undefined ? [] : motorDe(camposVivos(def), o).conferirCondicao(x.quando).dependencias)].filter(Boolean))],
    unidades: Object.fromEntries(Object.entries(x.liga ?? {}).flatMap(([nome, l]) => { const u = l.campo && unidadeGuardada(camposVivos(def), campoDe(def, l.campo)); return u ? [[nome, u]] : []; })),
  }));
/** @param {Record<string, any>} def @param {string} id @param {Record<string, any>} valores */
const valorParaIntegrar = (def, id, valores) => {
  const c = camposVivos(def).find((x) => x.id === id);
  return c && ['opcao'].includes(String(tipoDe(c.tipo)?.base)) ? textoDoValor(c, valores[id]) : valores[id] ?? null;
};
