/**
 * MAK Studio — o que a tela precisa saber para desenhar um formulário e uma lista, tirado só da definição.
 *
 * Aqui não há desenho: sai uma descrição (qual controle, em que ordem, com que valor, obrigatório ou não) e quem desenha
 * são os componentes que o sistema já tem. Um módulo novo não pede tela nova.
 */

import { ACOES_DO_MODULO, ehObjeto, iguais } from './constantes.js';
import { podeEditarCampo, podeVerCampo } from './acesso.js';
import { ORDENS_DO_REGISTRO, operadoresDoFiltro } from './consulta.js';
import { acoesDoModulo, campoDe, campoIndexado, camposVivos, etapasDe, serveDeCalendario, serveDeQuadro } from './definicao.js';
import { contaDoCampo, motorDe } from './motor.js';
import { prepararRegistro, textoDoValor, valoresIniciais } from './registro.js';
import { campoAutomatico, campoCalculado, casasDoCampo, tipoDe, unidadeDoCampo, vazio } from './tipos.js';

/** Base do tipo → controle que a tela usa. O sistema liga cada nome ao componente dele. */
export const CONTROLES = Object.freeze({
  texto: 'texto', texto_longo: 'texto_longo', numero: 'numero', data: 'data', hora: 'hora', data_hora: 'data_hora', periodo: 'periodo',
  opcao: 'escolha', opcoes: 'varias_escolhas', logico: 'sim_nao', vinculo: 'cadastro', arquivos: 'fotos', gps: 'posicao', linhas: 'itens', sequencia: 'numero_automatico',
});

/** Tipos guardados como outro, com o controle próprio. @type {Readonly<Record<string, string>>} */
const CONTROLE_PROPRIO = Object.freeze({ assinatura: 'assinatura', documento: 'documentos', anexo: 'documentos', ponto_geografico: 'ponto', codigo_lido: 'codigo' });

/** Situações em que cada ação cabe: a mesma tabela vale no servidor. */
export const SITUACOES_DA_ACAO = Object.freeze({
  criar: [], alterar: ['aberto', 'recusado'], confirmar: ['aberto', 'recusado'], aprovar: ['aguardando_aprovacao'], recusar: ['aguardando_aprovacao'],
  cancelar: ['confirmado', 'aguardando_aprovacao'], excluir: ['aberto', 'recusado', 'cancelado'],
  // A etapa anda também depois de confirmar. Esperando aprovação, não: quem aprova decide sobre o que viu.
  passar: ['aberto', 'recusado', 'confirmado'],
});
/** Ação do comando → permissão do módulo. Passar de etapa pede aqui só ver: quem passa cada uma é a passagem que diz (`etapas.js`). */
export const PERMISSAO_DA_ACAO = Object.freeze({ criar: 'novo', alterar: 'editar', confirmar: 'confirmar', aprovar: 'aprovar', recusar: 'aprovar', cancelar: 'cancelar', excluir: 'excluir', passar: 'visualizar' });

/**
 * O que a pessoa pode fazer com um registro agora (`null` = o que pode fazer sem registro nenhum).
 * @param {Record<string, any>} def @param {{ situacao: string }|null} registro @param {readonly string[]} acoes as ações que ela tem no módulo
 */
export const acoesPossiveis = (def, registro, acoes) => {
  const doModulo = new Set(acoesDoModulo(def).filter((a) => ACOES_DO_MODULO.includes(a) && acoes.includes(a)));
  return Object.entries(PERMISSAO_DA_ACAO).filter(([acao, permissao]) => doModulo.has(permissao) && (acao !== 'passar' || etapasDe(def) !== null) && (registro ? SITUACOES_DA_ACAO[/** @type {keyof typeof SITUACOES_DA_ACAO} */ (acao)].includes(registro.situacao) : acao === 'criar')).map(([acao]) => acao);
};

/** As seções do formulário; campo que a definição não pôs em nenhuma vai no fim, para nunca sumir. @param {Record<string, any>} def */
const secoesDo = (def) => {
  const vivos = new Set(camposVivos(def).map((c) => c.id));
  const secoes = (def.telas?.formulario?.secoes ?? []).map((/** @type {any} */ s) => ({ id: s.id, rotulo: s.rotulo ?? null, grupos: s.grupos.map((/** @type {string[]} */ g) => g.filter((id) => vivos.has(id))) }));
  const postos = new Set(secoes.flatMap((/** @type {any} */ s) => s.grupos.flat()));
  const soltos = [...vivos].filter((id) => !postos.has(id));
  return soltos.length ? [...secoes, { id: 'demais', rotulo: null, grupos: soltos.map((id) => [id]) }] : secoes;
};

/**
 * Um campo pronto para desenhar.
 * @param {Record<string, any>} c @param {any} valor @param {{ obrigatorio: boolean, editavel: boolean, erro: string|null, casas?: number }} o
 */
const campoDaTela = (c, valor, { obrigatorio, editavel, erro, casas = casasDoCampo(c) }) => {
  const tipo = /** @type {any} */ (tipoDe(c.tipo));
  const escolhidas = new Set(Array.isArray(valor) ? valor : [valor]);
  return {
    id: c.id, rotulo: c.rotulo, ajuda: c.ajuda ?? null, traducoes: c.traducoes ?? null, controle: CONTROLE_PROPRIO[tipo.id] ?? CONTROLES[/** @type {keyof typeof CONTROLES} */ (tipo.base)], tipo: c.tipo, largura: c.largura ?? null,
    valor: valor ?? null, obrigatorio, editavel, calculado: campoCalculado(c),
    erro,
    ...(tipo.base === 'numero' ? { casas, casas_a_vista: Number.isInteger(c.casas) || casas <= 2 ? casas : 0, unidade: unidadeDoCampo(c), minimo: c.minimo ?? null, maximo: c.maximo ?? null } : {}),
    ...(tipo.base === 'data' ? { minimo: c.minimo ?? null, maximo: c.maximo ?? null } : {}),
    ...(tipo.base === 'texto' || tipo.base === 'texto_longo' ? { max_caracteres: c.max_caracteres ?? null, mascara: c.mascara ?? null } : {}),
    // Opção desligada só aparece onde já estava escolhida.
    ...(c.opcoes ? { opcoes: c.opcoes.filter((/** @type {any} */ x) => x.inativa !== true || escolhidas.has(x.id)) } : {}),
    ...(tipo.base === 'vinculo' ? { alvo: c.alvo, multiplo: c.multiplo === true, restrito_por: c.restrito_por ?? null } : {}),
    ...(tipo.base === 'arquivos' ? { limite: c.limite ?? null } : {}),
  };
};

/**
 * O formulário de um registro, já com as contas feitas, o que aparece e o que falta.
 * @param {Record<string, any>} def
 * @param {{ registro?: { valores: Record<string, any>, numero?: number|null, situacao: string }|null, entrada?: Record<string, any>, contexto: import('./registro.js').ContextoDoRegistro, acoes: readonly string[], mostrar_erros?: boolean, frase?: (f: import('./registro.js').Falha) => string }} o
 *   `entrada`: o que a pessoa mexeu; `mostrar_erros`: só depois de tentar salvar; `frase`: como o sistema diz a falha no idioma da pessoa
 */
export const formularioDoRegistro = (def, { registro = null, entrada = {}, contexto, acoes, mostrar_erros = false, frase = (f) => f.mensagem }) => {
  const grupos = contexto.grupos ?? null;
  const possiveis = acoesPossiveis(def, registro, acoes);
  const podeSalvar = possiveis.includes(registro ? 'alterar' : 'criar');
  const r = prepararRegistro(def, entrada, { ...contexto, anteriores: registro?.valores ?? null });
  const campos = camposVivos(def);
  const etapa = etapasDe(def)?.campo;
  const motor = motorDe(campos, { hoje: contexto.hoje });
  const cobra = (/** @type {any} */ m, /** @type {any} */ c, /** @type {any} */ valores) => c.obrigatorio === true || (c.obrigatorio_se !== undefined && m.vale(c.obrigatorio_se, valores));
  /**
   * O valor na tela. O recusado continua como foi digitado, para a pessoa corrigir em vez de digitar de novo; o texto também: o
   * que se grava vai sem o espaço do fim, e tirá-lo enquanto ela digita juntaria as palavras.
   * @param {Record<string, any>} c @param {any} lido @param {any} digitado @param {boolean} recusado
   */
  const naTela = (c, lido, digitado, recusado) => (digitado !== undefined && (recusado || (typeof digitado === 'string' && ['texto', 'texto_longo'].includes(String(tipoDe(c.tipo)?.base)))) ? digitado : lido);
  const recusou = (/** @type {(f: import('./registro.js').Falha) => boolean} */ qual) => r.erros.some((e) => e.codigo !== 'obrigatorio' && qual(e));
  // Só olhando, a conta é a que foi gravada, como na lista: refeita agora, o dia de hoje ou a etapa nova a mudariam.
  const gravado = registro && !podeSalvar ? registro.valores : null;
  const comGravada = (/** @type {any} */ f, /** @type {any} */ v, /** @type {any} */ eram) => (gravado && contaDoCampo(f) ? eram?.[f.id] ?? null : v);
  /** @param {string} id */
  const montar = (id) => {
    const c = /** @type {Record<string, any>} */ (campoDe(def, id));
    if (c.oculto === true || c.visivel === false || r.ocultos.includes(id) || !podeVerCampo(c, grupos)) return [];
    const erros = mostrar_erros ? r.erros.filter((e) => e.campo === id) : [];
    const erroDe = (/** @type {(f: import('./registro.js').Falha) => boolean} */ qual) => { const f = erros.find(qual); return f ? frase(f) : null; };
    const editavel = podeSalvar && !campoAutomatico(c) && c.somente_leitura !== true && !c.copiado_de && podeEditarCampo(c, grupos) && c.id !== etapa;
    const recusado = recusou((e) => e.campo === id && !e.linha);
    const pronto = campoDaTela(c, c.tipo === 'numero_automatico' ? registro?.numero : naTela(c, comGravada(c, r.valores[id], gravado), editavel || recusado ? entrada[id] : undefined, recusado), { obrigatorio: cobra(motor, c, r.valores), editavel, erro: erroDe((e) => !e.linha), casas: casasDoCampo(c, campos) });
    if (c.tipo !== 'subtabela') return [pronto];
    const doItem = (c.campos ?? []).filter((/** @type {any} */ f) => f.aposentado !== true);
    const motorDoItem = motorDe(doItem, { hoje: contexto.hoje });
    const gravadas = new Map((gravado?.[id] ?? []).map((/** @type {any} */ l) => [l.linha_id, l.valores]));
    const digitadas = new Map(Array.isArray(entrada[id]) ? entrada[id].filter(ehObjeto).map((l) => [l.linha_id, l.valores]) : []);
    return [{
      ...pronto, valor: undefined, colunas: doItem.map((/** @type {any} */ f) => ({ id: f.id, rotulo: f.rotulo, ...(f.restrito_por ? { restrito_por: f.restrito_por } : {}) })),
      itens: (r.valores[id] ?? []).map((/** @type {any} */ l) => ({
        // `valores`: de onde a tela parte ao mexer em outro campo do item. O que está errado ou escondido agora não se perde.
        linha_id: l.linha_id, valores: { ...Object.fromEntries(doItem.map((/** @type {any} */ f) => [f.id, l.valores[f.id]])), ...digitadas.get(l.linha_id) },
        campos: doItem.filter((/** @type {any} */ f) => f.visivel !== false && (f.visivel_se === undefined || motorDoItem.vale(f.visivel_se, l.valores)))
          .map((/** @type {any} */ f) => campoDaTela(f, naTela(f, comGravada(f, l.valores[f.id], gravadas.get(l.linha_id)), digitadas.get(l.linha_id)?.[f.id], recusou((e) => e.campo === id && e.linha === l.linha_id && e.item === f.id)), { obrigatorio: cobra(motorDoItem, f, l.valores), editavel: editavel && !campoAutomatico(f) && f.somente_leitura !== true, erro: erroDe((e) => e.linha === l.linha_id && e.item === f.id) })),
      })),
    }];
  };
  const secoes = secoesDo(def).map((/** @type {any} */ s) => ({ ...s, grupos: s.grupos.map((/** @type {string[]} */ g) => g.flatMap(montar)).filter((/** @type {any[]} */ g) => g.length) })).filter((/** @type {any} */ s) => s.grupos.length);
  return {
    titulo: registro ? null : `${def.nome}`, secoes, valores: r.valores, pronto: r.ok, erros: mostrar_erros ? r.erros : [], avisos: r.avisos, pede_aprovacao: r.pedeAprovacao,
    acoes: possiveis,
  };
};

/**
 * O que a pessoa preencheu, só com os campos que o módulo ainda tem: ele pode ser publicado de novo com o formulário aberto.
 * @param {Record<string, any>} def @param {Record<string, any>} entrada @param {Record<string, any>} [antes] o que já está gravado, que continua gravado
 * @returns {{ entrada: Record<string, any>, sairam: string[] }} `sairam`: os nomes do que a pessoa preencheu e saiu
 */
export const soOQueExiste = (def, entrada, antes = {}) => {
  /** @type {Set<string>} */ const sairam = new Set();
  /** @param {any[]} campos @param {Record<string, any>} valores @param {Record<string, any>} eram */
  const limpar = (campos, valores, eram) => Object.fromEntries(Object.entries(valores ?? {}).flatMap(([id, v]) => {
    const c = campos.find((x) => x.id === id);
    if (!c || c.aposentado === true) { if (!vazio(v) && !iguais(v, eram[id])) sairam.add(String(c?.rotulo ?? '')); return []; }
    const linha = (/** @type {any} */ l) => (Array.isArray(eram[id]) ? eram[id] : []).find((/** @type {any} */ x) => x.linha_id === l?.linha_id)?.valores ?? {};
    return [[id, c.tipo === 'subtabela' && Array.isArray(v) ? v.map((l) => ({ ...l, valores: limpar(c.campos ?? [], l?.valores, linha(l)) })) : v]];
  }));
  return { entrada: limpar(def.campos ?? [], entrada, antes), sairam: [...sairam] };
};

/** Como começa um registro novo. @param {Record<string, any>} def @param {import('./registro.js').ContextoDoRegistro} ctx */
export const entradaInicial = (def, ctx) => Object.fromEntries(Object.entries(valoresIniciais(def, ctx)).filter(([, v]) => !vazio(v)));

/**
 * O que muda na entrada quando a pessoa escolhe um cadastro: o próprio, as cópias dele e o que deixa de servir.
 * @param {Record<string, any>} def @param {string} campoId @param {{ id: string, rotulo: string, dados?: Record<string, any>, listas?: Record<string, string[]> }|null} opcao @param {Record<string, any>} valores
 */
export const escolherCadastro = (def, campoId, opcao, valores) => {
  const campos = camposVivos(def);
  /** @type {Record<string, any>} */
  const entrada = { [campoId]: opcao && { id: opcao.id, rotulo: opcao.rotulo } };
  /** @type {Record<string, any>} */
  const copias = {};
  // O que deixa de servir leva junto o que dependia dele: sem o combustível, a unidade que veio dele também sai.
  const seguir = (/** @type {string} */ origem, /** @type {typeof opcao} */ escolhida) => {
    for (const c of campos) {
      if (c.copiado_de?.vinculo === origem) copias[c.id] = escolhida?.dados?.[c.copiado_de.dado] ?? null;
      if (c.restrito_por?.vinculo !== origem || vazio(valores[c.id]) || Object.hasOwn(entrada, c.id)) continue;
      const aceitos = escolhida?.listas?.[c.restrito_por.lista];
      // De várias escolhas, ficam as que ainda servem.
      const eram = [valores[c.id]].flat();
      const ficam = escolhida ? eram.filter((x) => !aceitos || aceitos.includes(x?.id)) : [];
      if (ficam.length === eram.length) continue;
      entrada[c.id] = ficam.length ? ficam : null;
      if (!ficam.length) seguir(c.id, null);
    }
  };
  seguir(campoId, opcao);
  return { entrada, copias };
};

/** Campo que cabe numa coluna da lista. @param {Record<string, any>} c */
export const serveDeColuna = (c) => !['linhas', 'arquivos', 'gps', 'texto_longo'].includes(String(tipoDe(c.tipo)?.base));

/**
 * A lista: colunas, filtros, ordem e totais que esta pessoa pode ver.
 * @param {Record<string, any>} def @param {import('./acesso.js').GruposDaPessoa} grupos
 */
export const listaDoModulo = (def, grupos) => {
  const ve = (/** @type {string} */ id) => { const c = campoDe(def, id); return c && c.aposentado !== true && c.oculto !== true && podeVerCampo(c, grupos) ? c : null; };
  const { colunas, filtros_rapidos = [], ordem, totais = [], agrupar = null, modo = 'tabela', quadro_por, calendario_por } = def.telas?.listagem ?? {};
  const escolhidas = colunas ? colunas.filter((/** @type {any} */ x) => x.visivel !== false) : camposVivos(def).filter(serveDeColuna).slice(0, 8).map((c) => ({ campo: c.id }));
  const coluna = (/** @type {any} */ c) => ({ id: c.id, rotulo: c.rotulo, tipo: c.tipo, controle: CONTROLES[/** @type {keyof typeof CONTROLES} */ (tipoDe(c.tipo)?.base)], ordena: campoIndexado(c) || c.tipo === 'numero_automatico', ...(tipoDe(c.tipo)?.base === 'numero' ? { casas: casasDoCampo(c, def.campos), unidade: unidadeDoCampo(c) } : {}) });
  // Sem poder ver o campo que divide o quadro ou marca o dia, a pessoa fica com a tabela.
  const [quadro, calendario] = [quadro_por && ve(quadro_por) ? quadro_por : null, calendario_por && ve(calendario_por) ? calendario_por : null];
  return {
    nome: def.nome_plural ?? def.nome, modo: (modo === 'quadro' && !quadro) || (modo === 'calendario' && !calendario) ? 'tabela' : modo, quadro_por: quadro, calendario_por: calendario, agrupar: agrupar && ve(agrupar) ? agrupar : null,
    colunas: escolhidas.flatMap((/** @type {any} */ x) => { const c = ve(x.campo); return c ? [{ ...coluna(c), largura: x.largura ?? null }] : []; }),
    filtros: camposVivos(def).filter((c) => ve(c.id) && campoIndexado(c)).map((c) => ({ ...coluna(c), operadores: operadoresDoFiltro(c), rapido: filtros_rapidos.includes(c.id), ...(c.opcoes ? { opcoes: c.opcoes } : {}), ...(c.alvo ? { alvo: c.alvo } : {}) })),
    ordem: ordem && (ORDENS_DO_REGISTRO.includes(ordem.campo) || ve(ordem.campo)) ? ordem : { campo: 'numero', direcao: 'desc' },
    totais: totais.filter((/** @type {string} */ id) => ve(id)),
    pesquisa: camposVivos(def).filter((c) => c.pesquisa === true && ve(c.id)).map((c) => c.rotulo),
  };
};

/**
 * Por que campos esta pessoa pode dividir um quadro (a etapa do processo primeiro) e marcar um calendário, e de onde sai a foto do cartão.
 * @param {Record<string, any>} def @param {import('./acesso.js').GruposDaPessoa} grupos
 */
export const visoesDoModulo = (def, grupos) => {
  const etapa = etapasDe(def)?.campo;
  const ve = camposVivos(def).filter((c) => c.oculto !== true && podeVerCampo(c, grupos));
  const quadro = ve.filter(serveDeQuadro);
  return { quadro: [...quadro.filter((c) => c.id === etapa), ...quadro.filter((c) => c.id !== etapa)], calendario: ve.filter(serveDeCalendario), foto: ve.find((c) => c.tipo === 'foto') ?? null };
};

/**
 * Uma célula: o texto pronto quando não depende do idioma, e o valor puro (número, data) para o sistema formatar.
 * @param {Record<string, any>} campo @param {any} valor
 */
export const celula = (campo, valor) => {
  const base = tipoDe(campo.tipo)?.base;
  const cor = base === 'opcao' ? campo.opcoes?.find((/** @type {any} */ o) => o.id === valor)?.cor ?? null : null;
  if (['numero', 'data', 'data_hora', 'periodo'].includes(String(base))) return { controle: CONTROLES[/** @type {keyof typeof CONTROLES} */ (base)], valor: vazio(valor) ? null : valor, texto: null, cor };
  if (base === 'arquivos' || base === 'linhas') return { controle: CONTROLES[/** @type {keyof typeof CONTROLES} */ (base)], valor: Array.isArray(valor) ? valor.length : 0, texto: null, cor };
  return { controle: CONTROLES[/** @type {keyof typeof CONTROLES} */ (base)], valor: vazio(valor) ? null : valor, texto: textoDoValor(campo, valor) || null, cor };
};
