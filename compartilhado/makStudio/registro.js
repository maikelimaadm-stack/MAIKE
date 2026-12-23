/**
 * MAK Studio — o registro de um módulo: conferir, completar e calcular.
 *
 * A mesma função roda no aparelho (para mostrar na hora, também sem internet) e no servidor (que é quem decide). A
 * entrada é um remendo: campo ausente fica como estava; campo com `null` é esvaziado. Valor calculado que vier de fora
 * é ignorado e refeito.
 */

import { ordenarDependencias } from '../plataforma/index.js';
import { podeEditarCampo, podeVerCampo } from './acesso.js';
import { cortar, ehObjeto, semAcento, iguais, textoEstavel } from './constantes.js';
import { campoDe, campoIndexado, camposVivos, dependenciasDosCampos, etapasDe, ligadasAItens } from './definicao.js';
import { contaDoCampo, motorDe, unidadeGuardada } from './motor.js';
import { campoAutomatico, casasDoCampo, contaParaGuardar, dataParaGuardar, lerValor, linhasDoIndice, tipoDe, vazio } from './tipos.js';

/**
 * @typedef {{ campo: string|null, linha?: string, item?: string, codigo: string, mensagem: string }} Falha
 * @typedef {{ grupos?: import('./acesso.js').GruposDaPessoa, anteriores?: Record<string, any>|null,
 *   hoje: string, agora: string, fuso?: string|null, usuario?: { id: string, rotulo: string }|null, copias?: Record<string, any>, etapa?: { campo: string, inicial: string }|null }} ContextoDoRegistro
 *   `etapa`: o campo que guarda a etapa do processo (`prepararRegistro` põe); `fuso`: o da fazenda; sem ele, a hora de agora é a do aparelho
 */

/** "HH:MM" do relógio de parede num fuso. @param {string} instante @param {string|null} [fuso] */
const horaNoFuso = (instante, fuso) => {
  const ler = (/** @type {string|undefined} */ timeZone) => new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23', numberingSystem: 'latn' }).format(new Date(instante));
  try { return ler(fuso || undefined); } catch { return ler(undefined); }
};

/** O valor sem o nome dos cadastros: renomear o cadastro não é mudar o registro. @param {Record<string, any>} c @param {any} v @returns {any} */
const semOsNomes = (c, v) => {
  if (vazio(v)) return null;
  if (c.tipo === 'vinculo') return Array.isArray(v) ? v.map((x) => x?.id) : v.id;
  if (c.tipo !== 'subtabela' || !Array.isArray(v)) return v;
  return v.map((l) => ({ ...l, valores: { ...l?.valores, ...Object.fromEntries((c.campos ?? []).map((/** @type {any} */ f) => [f.id, semOsNomes(f, l?.valores?.[f.id])])) } }));
};
/** @param {Record<string, any>} c @param {any} a @param {any} b */
const mesmoValor = (c, a, b) => iguais(semOsNomes(c, a), semOsNomes(c, b));

/** @param {Record<string, any>} campo @param {ContextoDoRegistro} ctx */
const padraoDo = (campo, ctx) => {
  if (vazio(campo.padrao)) return null;
  const eu = ctx.usuario && { id: ctx.usuario.id, rotulo: ctx.usuario.rotulo };
  if (campo.padrao === 'hoje') return ctx.hoje;
  if (campo.padrao === 'agora') return tipoDe(campo.tipo)?.base === 'hora' ? horaNoFuso(ctx.agora, ctx.fuso) : ctx.agora;
  if (campo.padrao === 'usuario_atual') return eu ? (campo.multiplo === true ? [eu] : eu) : null;
  const lido = lerValor(campo, campo.padrao);
  return lido.ok ? lido.valor : null;
};

/** Os valores com a etapa à vista: o registro de antes das etapas está na primeira, também na lista, no filtro e no relatório. @param {Record<string, any>} def @param {Record<string, any>} valores @returns {Record<string, any>} */
export const comEtapa = (def, valores) => { const e = etapasDe(def); return e && vazio(valores?.[e.campo]) ? { ...valores, [e.campo]: e.inicial } : valores; };

/** Os valores com que um registro novo começa. @param {Record<string, any>} def @param {ContextoDoRegistro} ctx */
export const valoresIniciais = (def, ctx) => {
  const e = etapasDe(def);
  return Object.fromEntries(camposVivos(def).filter((c) => !campoAutomatico(c)).map((c) => [c.id, c.id === e?.campo ? e.inicial : padraoDo(c, ctx)]));
};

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
    // A etapa começa na primeira e só muda passando (`etapas.js`), que confere quem pode e de onde para onde.
    if (!o.onde && ctx.etapa?.campo === c.id) {
      v[c.id] = anterior ?? ctx.etapa.inicial;
      // Para quem não a vê, um palpite certo e um errado têm a mesma resposta. No registro novo, a primeira não é segredo.
      if (!o.novo && entrada[c.id] !== undefined && !podeVerCampo(c, grupos)) erros.push(falha(c, 'sem_permissao_campo', 'não pode ser alterado por você'));
      continue;
    }
    // O que se copia de um cadastro vem só de `copias` (passo 3): quem manda o valor não o muda.
    if (c.copiado_de && !o.onde) { v[c.id] = anterior; continue; }
    if (entrada[c.id] === undefined) { v[c.id] = o.novo ? padraoDo(c, ctx) : anterior; continue; }
    // Quem não vê o campo não o manda, nem com o mesmo valor: aceitar o valor certo seria um jeito de descobri-lo.
    if (!podeVerCampo(c, grupos) && !(o.novo && vazio(entrada[c.id]))) { erros.push(falha(c, 'sem_permissao_campo', 'não pode ser alterado por você')); v[c.id] = anterior; continue; }
    if (iguais(entrada[c.id], anterior) && !o.novo && c.tipo !== 'subtabela') { v[c.id] = anterior; continue; }
    // Num registro novo, a tela manda junto o valor inicial do que a pessoa só vê. O dia e a hora são os daqui: os dela são de quando abriu.
    const semMexer = !podeEditarCampo(c, grupos);
    if (o.novo && (semMexer || c.somente_leitura === true) && (['hoje', 'agora'].includes(c.padrao) || (semMexer && vazio(entrada[c.id])))) { v[c.id] = padraoDo(c, ctx); continue; }
    if (semMexer && !o.novo && mesmoValor(c, entrada[c.id], anterior)) { v[c.id] = anterior; continue; }
    if (semMexer && !(o.novo && mesmoValor(c, entrada[c.id], padraoDo(c, ctx)))) { erros.push(falha(c, 'sem_permissao_campo', 'não pode ser alterado por você')); v[c.id] = anterior; continue; }
    const lido = lerValor(c, entrada[c.id], anterior);
    if (!lido.ok) { erros.push(falha(c, String(lido.codigo), String(lido.mensagem))); v[c.id] = anterior; continue; }
    if (c.somente_leitura === true && !mesmoValor(c, lido.valor, o.novo ? padraoDo(c, ctx) : anterior)) { erros.push(falha(c, 'somente_leitura', 'não pode ser alterado')); v[c.id] = anterior; continue; }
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
    if (c.copiado_de && !o.onde) {
      const origem = porId.get(c.copiado_de.vinculo);
      // Sem o cadastro (tirado, ou escondido por uma condição), não há o que copiar dele. Se quem está aqui não o vê, não dá para saber.
      if (origem && origem.oculto !== true && vazio(v[origem.id])) v[id] = null;
      else if (ctx.copias && Object.hasOwn(ctx.copias, id)) v[id] = ctx.copias[id] ?? null;
    }
    const conta = contaDoCampo(c);
    if (conta) {
      const casas = casasDoCampo(c, campos);
      const r = motor.calcular(conta, v, casas);
      v[id] = r.ok && !vazio(r.valor) ? (c.tipo === 'data_calculada' ? dataParaGuardar(r.valor) : contaParaGuardar(String(r.valor), casas)) : null;
      if (!r.ok || (!vazio(r.valor) && v[id] === null)) erros.push(falha(c, 'conta', 'não pôde ser calculado'));
    }
  }

  // O que a condição escondeu sai vazio: o que estava errado nele, ou nos itens dele, não tem mais o que corrigir. A recusa por permissão fica.
  const some = (/** @type {Falha} */ f) => f.codigo !== 'sem_permissao_campo' && ocultos.includes(String(o.onde ? f.item : f.campo));
  const [vivos, faltam] = [erros.filter((f) => !some(f)), pendencias.filter((f) => !some(f))];

  // 4. Obrigatórios: quem não vê o campo não é cobrado, mas o registro fica com a pendência à vista.
  for (const c of campos) {
    if (campoAutomatico(c) || ocultos.includes(c.id) || !vazio(v[c.id])) continue;
    const cobra = c.obrigatorio === true || (c.obrigatorio_se !== undefined && motor.vale(c.obrigatorio_se, v));
    if (!cobra) continue;
    // A cópia que apareceu agora: quem a lê no cadastro é o servidor, e o aparelho não tem o que cobrar.
    if (c.copiado_de && !o.onde && ctx.copias && !Object.hasOwn(ctx.copias, c.id) && !vazio(v[c.copiado_de.vinculo])) continue;
    if (podeEditarCampo(c, grupos) && c.somente_leitura !== true && c.visivel !== false) {
      if (!vivos.some((e) => e.campo === (o.onde?.campo ?? c.id) && (!o.onde || (e.linha === o.onde.linha && e.item === c.id)))) vivos.push(falha(c, 'obrigatorio', 'é obrigatório'));
    } else faltam.push(falha(c, 'obrigatorio', 'ficou sem preencher'));
  }
  return { valores: v, erros: vivos, pendencias: faltam, ocultos };
};

/**
 * @param {Record<string, any>} def @param {Record<string, any>} entrada @param {ContextoDoRegistro} ctx
 * @returns {{ ok: boolean, valores: Record<string, any>, erros: Falha[], avisos: Falha[], pendencias: Falha[], ocultos: string[], pedeAprovacao: boolean, soNoServidor: string[] }}
 */
export const prepararRegistro = (def, entrada, ctx) => {
  const antes = ehObjeto(ctx.anteriores) ? ctx.anteriores : {};
  const campos = camposVivos(def);
  const motor = motorDe(campos, { hoje: ctx.hoje });
  const etapa = etapasDe(def);
  const r = resolver(campos, ehObjeto(entrada) ? entrada : {}, antes, { ...ctx, etapa }, { novo: !ctx.anteriores });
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
  if (etapa && ehObjeto(entrada) && !vazio(entrada[etapa.campo]) && entrada[etapa.campo] !== valores[etapa.campo]) avisos.push(etapaSoPassando(def, etapa.campo));
  for (const regra of def.regras ?? []) {
    if (!vale(regra.quando, regra.id) || (regra.entao !== 'recusar' && !avisoServe(def, motor, regra.quando, ctx.grupos ?? null))) continue;
    (regra.entao === 'recusar' ? r.erros : avisos).push({ campo: regra.campo ?? null, codigo: `regra:${regra.id}`, mensagem: regra.mensagem });
  }
  const a = def.fluxo?.aprovacao;
  const pedeAprovacao = def.fluxo?.confirmacao === true && ehObjeto(a) && (a.sempre === true || (a.quando !== undefined && vale(a.quando, 'aprovacao')));
  return { ok: r.erros.length === 0, valores, erros: r.erros, avisos, pendencias: r.pendencias, ocultos: r.ocultos, pedeAprovacao, soNoServidor };
};

/** O aviso diz algo sobre o valor que o fez aparecer: quem não vê o campo não o recebe. @param {Record<string, any>} def @param {ReturnType<typeof motorDe>} motor @param {any} quando @param {import('./acesso.js').GruposDaPessoa} grupos */
export const avisoServe = (def, motor, quando, grupos) => grupos === null || motor.conferirCondicao(quando).dependencias.every((d) => podeVerCampo(campoDe(def, d), grupos));

/** A etapa que veio junto dos outros campos não vale: o registro fica na que estava. @param {Record<string, any>} def @param {string} campo @returns {Falha} */
export const etapaSoPassando = (def, campo) => ({ campo, codigo: 'etapa_so_passando', mensagem: `${campoDe(def, campo)?.rotulo ?? campo} não mudou aqui: use a ação de passar de etapa` });

/**
 * O que a pessoa mandou em campo que `def` não a deixa editar. Serve à versão de HOJE quando o pedido cita uma antiga: a
 * restrição criada depois vale para ele também. Mandar o que já estava gravado, ou nada num registro novo, não é mudar, mas
 * só para quem vê o campo: para quem não vê, a resposta é a mesma com qualquer valor.
 * @param {Record<string, any>} def @param {Record<string, any>} entrada @param {Record<string, any>|null} antigos  `null` = registro novo
 * @param {import('./acesso.js').GruposDaPessoa} grupos @param {Record<string, any>} [antiga] a versão citada: num registro novo, o campo que já
 *   era do mesmo grupo nela é conferido por `prepararRegistro`, que conhece o valor inicial @returns {Falha[]}
 */
export const mudancasSemPermissao = (def, entrada, antigos, grupos, antiga) => {
  const antes = antigos ?? {};
  /** @param {Record<string, any>} c @param {any} v @param {any} era @param {boolean} novo */
  const mudou = (c, v, era, novo) => v !== undefined && (podeVerCampo(c, grupos) ? !mesmoValor(c, v, era) : !(novo && vazio(v)));
  /** @param {Record<string, any>} c @param {Record<string, any>} onde @returns {Falha} */
  const falha = (c, onde) => ({ campo: c.id, ...onde, codigo: 'sem_permissao_campo', mensagem: `${c.rotulo ?? c.id} não pode ser alterado por você` });
  return camposVivos(def).flatMap((c) => {
    if (c.copiado_de || !mudou(c, entrada[c.id], antes[c.id], !antigos)) return [];
    if (!antigos && antiga && c.grupo_acesso && campoDe(antiga, c.id)?.grupo_acesso === c.grupo_acesso) return [];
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
  const serve = (/** @type {Record<string, any>} */ c, /** @type {any} */ v) => campoAutomatico(c) || Boolean(c.copiado_de) || vazio(v) || (lerValor(c, v, v).ok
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
  valores = comEtapa(def, valores);
  const partes = (def.titulo ?? []).map((/** @type {string} */ id) => {
    const c = camposVivos(def).find((x) => x.id === id);
    return c?.tipo === 'numero_automatico' ? (numero === null ? '' : String(numero)) : c ? textoDoValor(c, valores[id]) : '';
  }).filter(Boolean);
  return cortar(partes.join(' · ') || (numero === null ? String(def.nome ?? '') : `${def.nome} ${numero}`), 200);
};

/**
 * Os campos em que a busca procura: os marcados para isso; sem nenhum marcado, todos os que se leem, porque quem montou o módulo à
 * mão não os marca. @param {Record<string, any>} def
 */
export const camposDaBusca = (def) => {
  const vivos = camposVivos(def).filter((c) => podeVerCampo(c, {}));
  if (camposVivos(def).some((c) => c.pesquisa === true)) return vivos.filter((c) => c.pesquisa === true);
  return vivos.filter((c) => c.pesquisa !== false && ['texto', 'texto_longo', 'opcao', 'opcoes', 'vinculo', 'data'].includes(String(tipoDe(c.tipo)?.base)));
};

/** O texto em que a busca procura: nunca inclui campo de acesso restrito. @param {Record<string, any>} def @param {Record<string, any>} valores @param {number|null} [numero] */
export const buscaDoRegistro = (def, valores, numero = null) => cortar(semAcento([
  numero ?? '', ...camposDaBusca(def).map((c) => textoDoValor(c, comEtapa(def, valores)[c.id])),
].join(' ')), 4000);

/** Todas as linhas de índice do registro. @param {Record<string, any>} def @param {Record<string, any>} valores */
export const indiceDoRegistro = (def, valores) => camposVivos(def)
  .filter(campoIndexado)
  .flatMap((c) => linhasDoIndice(c, comEtapa(def, valores)[c.id]).map((l) => ({ campo_id: c.id, ...l })));

/**
 * O que decide título, busca e índice. Duas versões com a mesma assinatura guardam as três coisas igual: nada a refazer.
 * @param {Record<string, any>} def
 */
export const assinaturaDoIndice = (def) => {
  const daBusca = new Set(camposDaBusca(def).map((c) => c.id));
  const e = etapasDe(def);
  return textoEstavel([...(e ? [[e.campo, e.inicial]] : []), def.nome, def.titulo ?? [], camposVivos(def).filter((c) => campoIndexado(c) || daBusca.has(c.id) || (def.titulo ?? []).includes(c.id))
    .map((c) => [c.id, c.tipo, campoIndexado(c), daBusca.has(c.id), (c.opcoes ?? []).map((/** @type {any} */ o) => [o.id, o.rotulo])])]);
};

/**
 * O pedido que cada integração recebe deste registro (quem leva adiante é o servidor). `campos`: de onde saiu cada informação e a condição, que o
 * pedido também revela; `unidades`: a medida das que têm uma; `pedido.itens`, com `lista`: uma linha por item dela, quando a ligação sai de uma lista.
 * @param {Record<string, any>} def @param {Record<string, any>} valores @param {{ hoje?: string }} [o]
 */
export const pedidosDeIntegracao = (def, valores, o = {}) => (def.integracoes ?? [])
  .filter((/** @type {any} */ x) => x.ativa !== false && (x.quando === undefined || motorDe(camposVivos(def), o).vale(x.quando, valores)))
  .map((/** @type {any} */ x) => {
    const liga = /** @type {Array<[string, any]>} */ (Object.entries(x.liga ?? {}));
    const deItens = ligadasAItens(x.liga);
    const lista = deItens.length ? campoDe(def, deItens[0][1].itens) : undefined;
    const de = (/** @type {any} */ l) => (l.itens === undefined ? def : campoDe(def, l.itens) ?? {});
    return {
      integracao_id: x.id, tipo: x.tipo, ...(lista ? { lista: String(lista.id) } : {}),
      pedido: {
        ...Object.fromEntries(liga.filter(([, l]) => l.itens === undefined).map(([nome, l]) => [nome, l.fixo !== undefined ? l.fixo : valorParaIntegrar(def, l.campo, valores)])),
        ...(deItens.length ? { itens: (lista && valores[lista.id] ? valores[lista.id] : []).map((/** @type {any} */ i) => Object.fromEntries(deItens.map(([nome, l]) => [nome, valorParaIntegrar(de(l), l.campo, i.valores ?? {})]))) } : {}),
      },
      campos: [...new Set([...liga.map(([, l]) => l.itens ?? l.campo), ...(x.quando === undefined ? [] : motorDe(camposVivos(def), o).conferirCondicao(x.quando).dependencias)].filter(Boolean))],
      unidades: Object.fromEntries(liga.flatMap(([nome, l]) => { const u = l.campo && unidadeGuardada(camposVivos(de(l)), campoDe(de(l), l.campo)); return u ? [[nome, u]] : []; })),
    };
  });
/** @param {Record<string, any>} def o módulo, ou a lista de itens @param {string} id @param {Record<string, any>} valores */
const valorParaIntegrar = (def, id, valores) => {
  const c = camposVivos(def).find((x) => x.id === id);
  return c && ['opcao'].includes(String(tipoDe(c.tipo)?.base)) ? textoDoValor(c, valores[id]) : valores[id] ?? null;
};
