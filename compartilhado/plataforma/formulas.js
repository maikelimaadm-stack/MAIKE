/**
 * Base compartilhada — motor de fórmulas (indicadores, colunas calculadas dos relatórios, campos calculados do Studio).
 *
 * Uma fórmula é uma ÁRVORE DE DADOS (JSON), nunca texto executado: não há `eval`, `Function`, SQL nem nome livre. Nós:
 *   { valor: '450', grandeza?: 'massa', unidade?: 'g' } constante (texto canônico)
 *   { campo: 'peso' }                                   campo do registro
 *   { indicador: 'rebanho.cabecas' }                    outro indicador (só onde `indicadores` é entregue)
 *   { hoje: true }                                      o dia de hoje na fazenda (vem de quem calcula)
 *   { parametro: 'ate' }                                valor que vem de fora do registro (fim do período, uma meta…)
 *   { op: 'dividir', args: [a, b] }                     operação (ver OPERACOES)
 *   { op: 'arredondar', args: [a], casas: 2 }
 *   { op: 'converter', args: [a], para: 'h' }           a mesma medida em outra unidade (minuto → hora)
 *   { op: 'em_unidade', args: [a], grandeza: 'volume' } quem escreve garante a unidade de um número que a tem noutra coluna
 *   { op: 'se', condicao: <condição>, args: [então, senão] }
 *   { op: 'somar_dias', args: [data, dias] }            outra data; a parte quebrada dos dias não conta
 *   { agregar: 'soma', tabela: 'itens', valor: <conta da linha>, peso?: <conta>, onde?: <condição da linha> }
 *   { periodo: 'anterior', de: <conta> }                a mesma conta com os valores do período de comparação
 *
 * Regras:
 *  - conta exata (fração de inteiros); arredonda só em `arredondar` e na escrita do resultado, meio para cima;
 *  - valor vazio não vira zero: a conta inteira fica sem valor, com o motivo `VALOR_AUSENTE` (use `se_vazio` para dizer
 *    outra coisa); divisão por zero fica sem valor, com o motivo `DIVISAO_POR_ZERO`;
 *  - somar, subtrair e comparar grandezas diferentes reprova na validação (`UNIDADE_INCOMPATIVEL`), e também números que
 *    têm a unidade em colunas diferentes;
 *  - agregar linhas de unidades diferentes (`unidade_de`: quilo com litro, real com dólar) não dá número: a conta fica sem
 *    valor, com o motivo `UNIDADES_MISTURADAS` ou `MOEDAS_MISTURADAS`;
 *  - limite de tamanho e de profundidade: definição grande demais é recusada antes de qualquer conta.
 */
import { ErroPlataforma, emTexto, juntar } from './erros.js';
import {
  CEM, absoluto, arredondar, comparar, dividir, ehDecimalCanonico, ehZero, escreverDecimal, lerDecimal, multiplicar, negar, somar, subtrair,
} from './decimal.js';
import { acharCampo, ehNumerico, grandezaDoCampo, grandezaNaConta, lerDe, lerValor } from './campos.js';
import { combinarGrandezas, converterGrandeza, lerGrandeza, mesmaGrandeza } from './grandezas.js';
import { compilarCondicao, validarCondicao } from './condicoes.js';
import { AGREGACOES, criarAcumulador } from './agregacoes.js';
import { diasEntre, somarDias } from './periodos.js';

/** Muda quando a mesma fórmula puder dar outro resultado. Fica gravada em cada definição e em cada resultado guardado. */
export const VERSAO_MOTOR = 1;
export const LIMITES_FORMULA = Object.freeze({ profundidade: 12, nos: 200, linhas: 100_000 });
export const PREFIXO_INDICADOR = 'indicador:';

/** Operação → quantidade de argumentos [mínimo, máximo]. */
export const OPERACOES = Object.freeze({
  somar: [2, 20], subtrair: [2, 2], multiplicar: [2, 20], dividir: [2, 2], percentual: [2, 2], variacao_percentual: [2, 2],
  negativo: [1, 1], absoluto: [1, 1], arredondar: [1, 1], minimo: [2, 20], maximo: [2, 20], se: [2, 2], se_vazio: [2, 2], dias_entre: [2, 2], somar_dias: [2, 2], converter: [1, 1], em_unidade: [1, 1],
});

const ehObjeto = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const CASAS_MAXIMAS = 12;

/**
 * @typedef {import('./campos.js').Campos} Campos
 * @typedef {{ tipo: string, grandeza: import('./grandezas.js').Grandeza|null }} Analise
 * @typedef {{ campos: Campos, parametros?: Campos, indicadores?: Record<string, { grandeza?: any, tipo?: string }>, limites?: Partial<typeof LIMITES_FORMULA> }} ContextoFormula
 */

/** `?unidade` → `?tabela.unidade`. */
const naTabela = (/** @type {import('./grandezas.js').Grandeza|null} */ g, /** @type {string} */ tabela) => g && Object.fromEntries(Object.entries(g).map(([k, e]) => [k.startsWith('?') ? `?${tabela}.${k.slice(1)}` : k, e]));
const semMarcas = (/** @type {import('./grandezas.js').Grandeza|null} */ g) => Object.fromEntries(Object.entries(g ?? {}).filter(([k]) => !k.startsWith('?')));
const soMarcas = (/** @type {import('./grandezas.js').Grandeza|null} */ g) => Object.fromEntries(Object.entries(g ?? {}).filter(([k]) => k.startsWith('?')).map(([k, n]) => [k.slice(1), n]));

/** Confere uma árvore e devolve tipo, grandeza, dependências e problemas. @param {any} arvore @param {ContextoFormula} contexto */
const analisar = (arvore, contexto, caminhoBase = '') => {
  const { campos, parametros, indicadores, limites = {} } = contexto;
  const lim = { ...LIMITES_FORMULA, ...limites };
  /** @type {import('./erros.js').Problema[]} */
  const erros = [];
  const deps = new Set();
  let nos = 0;
  const erro = (codigo, caminho, mensagem) => { erros.push({ codigo, caminho, mensagem }); return null; };

  /** @returns {Analise|null} */
  const andar = (no, caminho, nivel, escopo, estado) => {
    nos += 1;
    if (nos === lim.nos + 1) erro('LIMITE_EXCEDIDO', caminho, `a fórmula passa de ${lim.nos} partes`);
    if (nos > lim.nos) return null;
    if (nivel > lim.profundidade) return erro('LIMITE_EXCEDIDO', caminho, `mais de ${lim.profundidade} níveis`);
    if (!ehObjeto(no)) return erro('FORMULA_INVALIDA', caminho, 'parte da fórmula inválida');
    const especies = ['valor', 'campo', 'parametro', 'indicador', 'hoje', 'op', 'agregar', 'periodo'].filter((k) => Object.hasOwn(no, k) && !(k === 'valor' && Object.hasOwn(no, 'agregar')));
    if (especies.length !== 1) return erro('FORMULA_INVALIDA', caminho, 'cada parte é uma coisa só: valor, campo, parametro, indicador, hoje, op, agregar ou periodo');
    const so = (...chaves) => {
      const extra = Object.keys(no).find((k) => !chaves.includes(k));
      if (extra) erro('FORMULA_INVALIDA', juntar(caminho, extra), `"${extra}" não é aceito aqui`);
      return !extra;
    };
    /** Condição dentro da fórmula: as contas dela usam o mesmo escopo e contam no mesmo limite. */
    const condicao = (c, onde, esc) => {
      const r = validarCondicao(c, {
        campos: esc.campos,
        expressoes: {
          validar: (x, cam) => {
            const antes = erros.length;
            const a = andar(x, juntar(onde, cam), nivel + 1, esc, estado);
            const problemas = erros.splice(antes);
            return { tipo: a?.tipo ?? 'decimal', grandeza: a?.grandeza ?? null, problemas, dependencias: [] };
          },
          avaliar: () => null,
        },
      });
      for (const e of r.erros) erros.push(e.caminho.startsWith(onde) ? e : { ...e, caminho: juntar(onde, e.caminho) });
      if (!esc.tabela) r.dependencias.forEach((d) => deps.add(d));
    };

    switch (especies[0]) {
      case 'valor':
        if (!so('valor', 'grandeza', 'unidade')) return null;
        if (!ehDecimalCanonico(no.valor)) return erro('NUMERO_INVALIDO', juntar(caminho, 'valor'), 'constante deve ser número em texto, com ponto decimal');
        try {
          return { tipo: 'decimal', grandeza: no.grandeza === undefined && no.unidade === undefined ? null : lerGrandeza(no.grandeza, no.unidade) };
        } catch (e) { return erro('GRANDEZA_DESCONHECIDA', juntar(caminho, 'grandeza'), /** @type {Error} */ (e).message); }
      case 'hoje': return so('hoje') && no.hoje === true ? { tipo: 'data', grandeza: {} } : erro('FORMULA_INVALIDA', caminho, 'use { hoje: true }');
      case 'campo': {
        if (!so('campo')) return null;
        const c = acharCampo(escopo.campos, no.campo);
        if (!c) return erro('CAMPO_DESCONHECIDO', juntar(caminho, 'campo'), `campo desconhecido: ${emTexto(no.campo)}`);
        if (!escopo.tabela) deps.add(no.campo);
        if (c.tipo === 'tabela') return erro('TIPO_INCOMPATIVEL', caminho, 'uma lista de linhas precisa de uma agregação (soma, contagem…)');
        return { tipo: c.tipo, grandeza: grandezaNaConta(c) };
      }
      case 'parametro': {
        if (!so('parametro')) return null;
        const c = acharCampo(parametros, no.parametro);
        if (!c || c.tipo === 'tabela') return erro('PARAMETRO_DESCONHECIDO', juntar(caminho, 'parametro'), `parâmetro desconhecido: ${emTexto(no.parametro)}`);
        return { tipo: c.tipo, grandeza: grandezaDoCampo(c) };
      }
      case 'indicador': {
        if (!so('indicador')) return null;
        if (escopo.tabela) return erro('FORMULA_INVALIDA', caminho, 'indicador não entra na conta de cada linha');
        const i = typeof no.indicador === 'string' && indicadores && Object.hasOwn(indicadores, no.indicador) ? indicadores[no.indicador] : null;
        if (!i) return erro('INDICADOR_DESCONHECIDO', juntar(caminho, 'indicador'), `indicador desconhecido: ${emTexto(no.indicador)}`);
        deps.add(`${PREFIXO_INDICADOR}${no.indicador}`);
        return { tipo: i.tipo ?? 'decimal', grandeza: lerGrandeza(i.grandeza) };
      }
      case 'periodo': {
        if (!so('periodo', 'de')) return null;
        if (no.periodo !== 'anterior') return erro('PERIODO_INVALIDO', juntar(caminho, 'periodo'), 'o único período de comparação é "anterior"');
        if (escopo.tabela || estado.anterior) return erro('PERIODO_INVALIDO', caminho, 'comparação dentro de outra comparação ou de uma linha não é aceita');
        return andar(no.de, juntar(caminho, 'de'), nivel + 1, escopo, { ...estado, anterior: true });
      }
      case 'agregar': {
        if (!so('agregar', 'tabela', 'valor', 'peso', 'onde')) return null;
        if (!AGREGACOES.includes(no.agregar)) return erro('AGREGACAO_DESCONHECIDA', juntar(caminho, 'agregar'), `agregação desconhecida: ${emTexto(no.agregar)}`);
        if (escopo.tabela) return erro('FORMULA_INVALIDA', caminho, 'agregação dentro de agregação não é aceita');
        const t = acharCampo(campos, no.tabela);
        if (!t || t.tipo !== 'tabela') return erro('CAMPO_DESCONHECIDO', juntar(caminho, 'tabela'), `lista desconhecida: ${emTexto(no.tabela)}`);
        deps.add(no.tabela);
        const esc = { campos: t.campos ?? {}, tabela: no.tabela };
        if (no.onde !== undefined) condicao(no.onde, juntar(caminho, 'onde'), esc);
        const temValor = no.valor !== undefined;
        if (!temValor && no.agregar !== 'contagem') return erro('FORMULA_INVALIDA', caminho, `"${no.agregar}" precisa de valor`);
        const v = temValor ? andar(no.valor, juntar(caminho, 'valor'), nivel + 1, esc, estado) : null;
        if (temValor && !v) return null;
        const ponderada = no.agregar === 'media_ponderada';
        if (ponderada !== (no.peso !== undefined)) return erro('FORMULA_INVALIDA', caminho, 'peso só vale (e é obrigatório) na média ponderada');
        if (ponderada) {
          const p = andar(no.peso, juntar(caminho, 'peso'), nivel + 1, esc, estado);
          if (!p) return null;
          if (!ehNumerico(p.tipo)) return erro('TIPO_INCOMPATIVEL', juntar(caminho, 'peso'), 'o peso deve ser número');
        }
        if (no.agregar === 'contagem' || no.agregar === 'contagem_distinta') return { tipo: 'inteiro', grandeza: {} };
        // Fora da lista, a coluna de unidade passa a ter o nome da lista: quilo de uma não se junta com litro de outra.
        const a = { ...(/** @type {Analise} */ (v)), grandeza: naTabela(/** @type {Analise} */ (v).grandeza, no.tabela) };
        const ordem = no.agregar === 'minimo' || no.agregar === 'maximo';
        if (!ehNumerico(a.tipo) && !(ordem && (a.tipo === 'data' || a.tipo === 'instante'))) return erro('TIPO_INCOMPATIVEL', juntar(caminho, 'valor'), `"${no.agregar}" não serve para ${a.tipo}`);
        // A média de inteiros tem casas: 1, 2 e 2 dá 1,67.
        return no.agregar === 'media' || ponderada ? { ...a, tipo: 'decimal' } : a;
      }
      default: break;
    }

    // Operações.
    const faixa = typeof no.op === 'string' && Object.hasOwn(OPERACOES, no.op) ? OPERACOES[/** @type {keyof typeof OPERACOES} */ (no.op)] : null;
    if (!faixa) return erro('OPERACAO_DESCONHECIDA', juntar(caminho, 'op'), `operação desconhecida: ${emTexto(no.op)}`);
    if (!so('op', 'args', ...(no.op === 'arredondar' ? ['casas'] : []), ...(no.op === 'converter' ? ['para'] : []), ...(no.op === 'em_unidade' ? ['grandeza', 'unidade'] : []), ...(no.op === 'se' ? ['condicao'] : []))) return null;
    if (!Array.isArray(no.args) || no.args.length < faixa[0] || no.args.length > faixa[1]) {
      return erro('FORMULA_INVALIDA', juntar(caminho, 'args'), `"${no.op}" leva ${faixa[0] === faixa[1] ? faixa[0] : `de ${faixa[0]} a ${faixa[1]}`} parte(s)`);
    }
    if (no.op === 'arredondar' && (!Number.isInteger(no.casas) || no.casas < 0 || no.casas > CASAS_MAXIMAS)) return erro('FORMULA_INVALIDA', juntar(caminho, 'casas'), `casas de 0 a ${CASAS_MAXIMAS}`);
    if (no.op === 'se') condicao(no.condicao, juntar(caminho, 'condicao'), escopo);
    const partes = no.args.map((x, i) => andar(x, juntar(caminho, `args[${i}]`), nivel + 1, escopo, estado));
    if (partes.some((p) => !p)) return null;
    const [a, b] = partes;
    const iguais = () => {
      const base = partes.find((p) => p.grandeza !== null) ?? a;
      return partes.every((p) => mesmaGrandeza(base.grandeza, p.grandeza)) ? base.grandeza : undefined;
    };
    if (no.op === 'dias_entre') {
      return a.tipo === 'data' && b.tipo === 'data' ? { tipo: 'inteiro', grandeza: { dias: 1 } } : erro('TIPO_INCOMPATIVEL', caminho, '"dias_entre" leva duas datas');
    }
    if (no.op === 'somar_dias') {
      if (a.tipo !== 'data' || !ehNumerico(b.tipo)) return erro('TIPO_INCOMPATIVEL', caminho, '"somar_dias" leva uma data e um número de dias');
      return !Object.keys(b.grandeza ?? {}).length || mesmaGrandeza(b.grandeza, { dias: 1 }) ? { tipo: 'data', grandeza: {} } : erro('UNIDADE_INCOMPATIVEL', caminho, 'só se somam dias a uma data');
    }
    const escolhe = no.op === 'se' || no.op === 'se_vazio';
    const numericas = partes.every((p) => ehNumerico(p.tipo));
    if (!numericas && !(escolhe && a.tipo === b.tipo)) return erro('TIPO_INCOMPATIVEL', caminho, `"${no.op}" leva números`);
    const tipo = partes.every((p) => p.tipo === a.tipo) && !['dividir', 'percentual', 'variacao_percentual'].includes(no.op) ? a.tipo : 'decimal';
    if (no.op === 'converter') {
      const r = converterGrandeza(a.grandeza, no.para);
      return r ? { tipo: 'decimal', grandeza: r.grandeza } : erro('UNIDADE_INCOMPATIVEL', juntar(caminho, 'para'), `não dá para converter para "${no.para}"`);
    }
    if (no.op === 'em_unidade') {
      const [marca, ...outras] = Object.keys(a.grandeza ?? {});
      if (!marca?.startsWith('?') || outras.length) return erro('UNIDADE_INCOMPATIVEL', caminho, '"em_unidade" só diz a unidade de um número que tem a unidade noutra coluna');
      try { return { tipo, grandeza: lerGrandeza(no.grandeza, no.unidade) }; } catch (e) { return erro('GRANDEZA_DESCONHECIDA', juntar(caminho, 'grandeza'), /** @type {Error} */ (e).message); }
    }
    if (no.op === 'multiplicar') return { tipo, grandeza: partes.map((p) => p.grandeza).reduce((x, y) => combinarGrandezas(x, y, 1)) };
    if (no.op === 'dividir') return { tipo, grandeza: combinarGrandezas(a.grandeza, b.grandeza, -1) };
    const g = iguais();
    if (g === undefined) return erro('UNIDADE_INCOMPATIVEL', caminho, `"${no.op}" junta medidas de grandezas diferentes`);
    return no.op === 'percentual' || no.op === 'variacao_percentual' ? { tipo: 'decimal', grandeza: {} } : { tipo, grandeza: g };
  };
  const analise = andar(arvore, caminhoBase, 1, { campos, tabela: null }, { anterior: false });
  return { analise, erros, dependencias: [...deps] };
};

/**
 * Confere uma fórmula contra os campos (e indicadores) que ela pode citar. Não calcula nada.
 * @param {any} arvore @param {ContextoFormula} contexto
 * `marcas`: as colunas de unidade de que o resultado depende, com o expoente (`{ unidade: 1 }` = na unidade da linha).
 * @returns {{ ok: boolean, tipo: string|null, grandeza: any, marcas: Record<string, number>, dependencias: string[], erros: import('./erros.js').Problema[] }}
 */
export const validarFormula = (arvore, contexto) => {
  const { analise, erros, dependencias } = analisar(arvore, contexto);
  const ok = !erros.length && Boolean(analise);
  return { ok, tipo: ok ? /** @type {Analise} */ (analise).tipo : null, grandeza: ok ? semMarcas(/** @type {Analise} */ (analise).grandeza) : null, marcas: ok ? soMarcas(/** @type {Analise} */ (analise).grandeza) : {}, dependencias, erros };
};

/** Sinal interno de "sem valor": sobe até um `se_vazio` ou até o resultado. */
class SemValor {
  /** @param {string} motivo */
  constructor(motivo) { this.motivo = motivo; }
}
const AUSENTE = new SemValor('VALOR_AUSENTE');
const POR_ZERO = new SemValor('DIVISAO_POR_ZERO');
const UNIDADES = new SemValor('UNIDADES_MISTURADAS');
const MOEDAS = new SemValor('MOEDAS_MISTURADAS');

/** Campos citados numa conta de linha (sem descer em condição). @param {any} no @param {Set<string>} [achados] */
const camposCitados = (no, achados = new Set()) => {
  if (!ehObjeto(no)) return achados;
  if (typeof no.campo === 'string') achados.add(no.campo);
  if (Array.isArray(no.args)) no.args.forEach((x) => camposCitados(x, achados));
  return achados;
};
/** Agregações em que a unidade da linha importa. */
const COM_UNIDADE = new Set(['soma', 'media', 'media_ponderada', 'minimo', 'maximo']);

/**
 * Compila uma fórmula válida: confere uma vez, calcula quantas quiser.
 * @param {any} arvore @param {ContextoFormula} contexto @param {{ hoje?: string, casas?: number|null }} [opcoes]
 * @returns {(valores: Record<string, any>, extra?: { anterior?: Record<string, any>, parametros?: Record<string, any>, parametrosAnterior?: Record<string, any>, indicadores?: Record<string, string|null>, indicadoresAnterior?: Record<string, string|null> }) => { ok: true, valor: any, motivo: string|null, avisos: Array<{ codigo: string, tabela: string, quantidade: number }>, moeda: string|null }}
 */
export const compilarFormula = (arvore, contexto, opcoes = {}) => {
  const v = validarFormula(arvore, contexto);
  if (!v.ok) throw new ErroPlataforma(v.erros[0].codigo, v.erros[0].mensagem, v.erros[0].caminho);
  const limiteLinhas = contexto.limites?.linhas ?? LIMITES_FORMULA.linhas;

  /** Cada nó vira uma função `(registro, estado) → valor lido | SemValor`. `estado` = { valores, parametros, indicadores, extra, avisos, moedas }. */
  const montar = (no, escopo) => {
    /** @param {any} c @param {Campos} campos */
    const condicao = (c, campos) => {
      /** @type {any} */
      let estadoAtual = null;
      const nos = new Map();
      const f = compilarCondicao(c, { campos }, {
        hoje: opcoes.hoje,
        expressoes: {
          validar: (x) => {
            const r = analisar(x, { ...contexto, campos: { ...contexto.campos, ...campos } });
            return { tipo: r.analise?.tipo ?? 'decimal', grandeza: r.analise?.grandeza ?? null, problemas: [], dependencias: [] };
          },
          avaliar: (x, registro) => {
            if (!nos.has(x)) nos.set(x, montar(x, campos));
            const r = nos.get(x)(registro, estadoAtual);
            // Unidades misturadas não viram "falso" em silêncio: a conta inteira fica sem valor.
            if (r === UNIDADES || r === MOEDAS) throw r;
            return r instanceof SemValor ? null : r;
          },
        },
      });
      return (registro, estado) => {
        const antes = estadoAtual;
        estadoAtual = estado;
        try { return f(registro); } finally { estadoAtual = antes; }
      };
    };

    if (Object.hasOwn(no, 'agregar')) {
      const { campos = {} } = contexto.campos[no.tabela];
      const onde = no.onde === undefined ? null : condicao(no.onde, campos);
      const valor = no.valor === undefined ? null : montar(no.valor, campos);
      const peso = no.peso === undefined ? null : montar(no.peso, campos);
      const tipo = no.valor === undefined ? 'booleano' : analisar(no.valor, { ...contexto, campos }).analise?.tipo ?? 'decimal';
      // Quem mede a linha em unidade própria (`unidade_de`): só se soma o que está na mesma.
      const medidos = COM_UNIDADE.has(no.agregar)
        ? [...camposCitados(no.valor), ...camposCitados(no.peso)].filter((id) => campos[id]?.unidade_de && !grandezaDoCampo(campos[id]).dinheiro)
          .map((id) => ({ unidade: /** @type {string} */ (campos[id].unidade_de), vistas: new Set() }))
        : [];
      return (_registro, deFora) => {
        // Contar títulos em real e em dólar é uma conta só; somar, não.
        const estado = COM_UNIDADE.has(no.agregar) ? deFora : { ...deFora, moedas: new Set() };
        for (const m of medidos) m.vistas.clear();
        const linhas = lerDe(estado.valores, no.tabela);
        if (linhas === null || linhas === undefined) return AUSENTE;
        if (!Array.isArray(linhas)) throw new ErroPlataforma('VALOR_INVALIDO', `"${no.tabela}" deve ser uma lista de linhas`);
        if (linhas.length > limiteLinhas) throw new ErroPlataforma('LIMITE_EXCEDIDO', `mais de ${limiteLinhas} linhas para uma conta`);
        const ac = criarAcumulador(no.agregar, tipo);
        const semVazio = (x) => (x instanceof SemValor ? null : x);
        for (const linha of linhas) {
          if (onde && !onde(linha, estado)) continue;
          // Com peso, a linha sem valor ou sem peso fica fora da conta: a moeda e a unidade dela também.
          const daLinha = peso ? { ...estado, moedas: new Set() } : estado;
          const v1 = valor ? semVazio(valor(linha, daLinha)) : true;
          const p1 = peso ? semVazio(peso(linha, daLinha)) : undefined;
          ac.juntar(v1, p1);
          if (peso) {
            if (v1 === null || p1 === null) continue;
            for (const m of daLinha.moedas) estado.moedas.add(m);
          }
          // Zero não tem unidade: saldo zerado em litro não atrapalha a soma em quilo.
          if (medidos.length && v1 !== null && !(typeof v1 === 'object' && ehZero(v1))) for (const m of medidos) m.vistas.add(lerDe(linha, m.unidade) ?? '');
        }
        if (COM_UNIDADE.has(no.agregar) && estado.moedas.size > 1) return MOEDAS;
        if (medidos.some((m) => m.vistas.size > 1)) return UNIDADES;
        const r = ac.resultado();
        if (r.vazios && no.agregar !== 'contagem' && no.agregar !== 'contagem_distinta') estado.avisos.push({ codigo: 'VALORES_VAZIOS_IGNORADOS', tabela: no.tabela, quantidade: r.vazios });
        return r.valor === null ? (r.motivo === 'DIVISAO_POR_ZERO' ? POR_ZERO : AUSENTE) : r.valor;
      };
    }
    if (Object.hasOwn(no, 'hoje')) {
      const x = lerValor('data', opcoes.hoje);
      if (x === null) throw new ErroPlataforma('HOJE_AUSENTE', 'a fórmula usa "hoje" e a data de hoje não foi informada');
      return () => x;
    }
    if (Object.hasOwn(no, 'valor')) { const x = lerDecimal(no.valor); return () => x; }
    if (Object.hasOwn(no, 'campo')) {
      const { tipo, unidade_de: moeda } = escopo[no.campo];
      const ler = (registro) => lerValor(tipo, lerDe(registro, no.campo)) ?? AUSENTE;
      if (!moeda || !grandezaDoCampo(escopo[no.campo]).dinheiro) return ler;
      return (registro, estado) => {
        const x = ler(registro);
        if (x !== AUSENTE && !ehZero(/** @type {import('./decimal.js').Fracao} */ (x))) estado.moedas.add(lerDe(registro, moeda) ?? '');
        return x;
      };
    }
    if (Object.hasOwn(no, 'parametro')) {
      const { tipo } = /** @type {Campos} */ (contexto.parametros)[no.parametro];
      return (_r, estado) => lerValor(tipo, lerDe(estado.parametros, no.parametro)) ?? AUSENTE;
    }
    if (Object.hasOwn(no, 'indicador')) {
      return (_r, estado) => {
        const x = lerDe(estado.indicadores, no.indicador);
        return x === null || x === undefined ? AUSENTE : lerDecimal(x);
      };
    }
    if (Object.hasOwn(no, 'periodo')) {
      const de = montar(no.de, escopo);
      return (_r, estado) => {
        const { anterior, indicadoresAnterior } = estado.extra;
        if (!anterior && !indicadoresAnterior) return AUSENTE;
        return de(anterior ?? {}, { ...estado, valores: anterior ?? {}, parametros: estado.extra.parametrosAnterior ?? {}, indicadores: indicadoresAnterior ?? {} });
      };
    }
    if (no.op === 'se') {
      const c = condicao(no.condicao, escopo);
      const [entao, senao] = no.args.map((x) => montar(x, escopo));
      return (r, estado) => (c(r, estado) ? entao(r, estado) : senao(r, estado));
    }
    const args = no.args.map((x) => montar(x, escopo));
    const fator = no.op === 'converter' ? converterGrandeza(analisar(no.args[0], { ...contexto, campos: escopo }).analise?.grandeza ?? null, no.para)?.fator : null;
    if (no.op === 'se_vazio') return (r, estado) => { const a = args[0](r, estado); return a === AUSENTE || a === POR_ZERO ? args[1](r, estado) : a; };
    /** @type {(x: any[]) => any} */
    const conta = {
      somar: (x) => x.reduce(somar),
      subtrair: ([a, b]) => subtrair(a, b),
      multiplicar: (x) => x.reduce(multiplicar),
      dividir: ([a, b]) => (ehZero(b) ? POR_ZERO : dividir(a, b)),
      percentual: ([a, b]) => (ehZero(b) ? POR_ZERO : dividir(multiplicar(a, CEM), b)),
      // Quanto `a` (agora) mudou em relação a `b` (antes), sobre o módulo de `b`: de −10 para −5 é +50%.
      variacao_percentual: ([a, b]) => (ehZero(b) ? POR_ZERO : dividir(multiplicar(subtrair(a, b), CEM), absoluto(b))),
      em_unidade: ([a]) => a,
      converter: ([a]) => multiplicar(a, /** @type {import('./decimal.js').Fracao} */ (fator)),
      negativo: ([a]) => negar(a),
      absoluto: ([a]) => absoluto(a),
      arredondar: ([a]) => arredondar(a, no.casas),
      minimo: (x) => x.reduce((a, b) => (comparar(b, a) < 0 ? b : a)),
      maximo: (x) => x.reduce((a, b) => (comparar(b, a) > 0 ? b : a)),
      dias_entre: ([a, b]) => lerDecimal(diasEntre(a, b)),
      somar_dias: ([a, b]) => somarDias(a, Number(b.n / b.d)),
    }[no.op];
    return (r, estado) => {
      const x = [];
      for (const f of args) {
        const y = f(r, estado);
        if (y instanceof SemValor) return y;
        x.push(y);
      }
      return conta(x);
    };
  };

  const f = montar(arvore, contexto.campos);
  const numerico = ehNumerico(/** @type {string} */ (v.tipo));
  return (valores, extra = {}) => {
    /** @type {Array<{ codigo: string, tabela: string, quantidade: number }>} */
    const avisos = [];
    /** @type {Set<string>} */
    const moedas = new Set();
    let r;
    try {
      r = f(valores, { valores, parametros: extra.parametros ?? {}, indicadores: extra.indicadores ?? {}, extra, avisos, moedas });
    } catch (e) {
      if (!(e instanceof SemValor)) throw e;
      r = e;
    }
    if (moedas.size > 1) r = MOEDAS;
    const moeda = moedas.size === 1 ? [...moedas][0] || null : null;
    if (r instanceof SemValor) return { ok: true, valor: null, motivo: r.motivo, avisos, moeda };
    const valor = numerico ? escreverDecimal(r, opcoes.casas ?? null) : v.tipo === 'instante' ? new Date(r).toISOString() : r;
    return { ok: true, valor, motivo: null, avisos, moeda };
  };
};

/**
 * Calcula uma fórmula para um registro. Fórmula ou valor inválido volta `{ ok: false, erro }`, sem lançar.
 * @param {any} arvore @param {Record<string, any>} valores
 * @param {ContextoFormula & { hoje?: string, casas?: number|null, anterior?: Record<string, any>, parametrosValores?: Record<string, any>, parametrosAnterior?: Record<string, any>, indicadoresValores?: Record<string, string|null> }} opcoes
 */
export const avaliarFormula = (arvore, valores, opcoes) => {
  try {
    return compilarFormula(arvore, opcoes, opcoes)(valores, {
      anterior: opcoes.anterior, parametros: opcoes.parametrosValores, parametrosAnterior: opcoes.parametrosAnterior, indicadores: opcoes.indicadoresValores,
    });
  } catch (e) {
    if (!(e instanceof ErroPlataforma)) throw e;
    return { ok: false, valor: null, motivo: null, erro: { codigo: e.codigo, caminho: e.caminho, mensagem: e.message } };
  }
};
