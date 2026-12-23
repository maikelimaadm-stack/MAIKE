/** Relatório — o que ele mostraria agora, em poucas linhas, para o cartão da conversa. Nada é gravado. */
import { ehNumerico } from '../../../../compartilhado/plataforma/index.js';
import { contaPorSi } from '../../../../compartilhado/plataforma/relatorios/index.js';
import { gerarRelatorio } from './gerar.js';

const EXEMPLOS = 3;
const COLUNAS = 4;

/** @param {{ porta: any, pessoa: any, empresaId: string, documento: any }} p @returns {Promise<{ linhas: Array<{ rotulo: string, valor: string }>, avisos: string[] }>} */
export const simularRelatorio = async (p) => {
  const r = await gerarRelatorio({ ...p, com_regional: true });
  // Cruzado, cada linha diz o total dela; sem o total, os primeiros valores, cada um com o nome da coluna dele.
  const comTotal = r.colunas.some((/** @type {any} */ c) => c.cruza?.total);
  const colunas = r.colunas.filter((/** @type {any} */ c) => !comTotal || contaPorSi(c));
  /** O mês e o ano de um grupo não são uma data inteira. @param {any} c @param {string} v */
  const doGrupo = (c, v) => (c.tipo === 'data' && v.length < 10 ? v.split('-').reverse().join('/') : null);
  const escrever = (/** @type {any} */ c, /** @type {any} */ l) => {
    const v = l.valores[c.id] ?? null;
    if (v === null) return '';
    const unidade = l.unidades[c.id];
    const texto = doGrupo(c, v) ?? r.regional.formatar({ ...c, unidade_de: unidade ? 'u' : undefined }, v, { u: unidade });
    const { de, valor } = c.cruza && !c.cruza.total ? c.cruza : { de: null, valor: null };
    const onde = de ? `${valor === null ? `sem ${de.nome.toLowerCase()}` : doGrupo(de, valor) ?? r.regional.formatar(de, valor, {})}: ` : '';
    return ehNumerico(c.tipo) || de ? `${onde}${c.nome} ${texto}` : texto;
  };
  const emTexto = (/** @type {any} */ l) => colunas.map((/** @type {any} */ c) => escrever(c, l)).filter(Boolean).slice(0, COLUNAS).join(', ');
  const soLinhas = r.linhas.filter((/** @type {any} */ l) => l.tipo === 'linha');
  const quantas = soLinhas.length + r.cortadas;
  return {
    linhas: [
      { rotulo: 'Se abrisse agora', valor: quantas ? `${quantas} ${quantas === 1 ? 'linha' : 'linhas'}, de ${r.registros} ${r.registros === 1 ? 'registro' : 'registros'}` : 'nenhuma linha' },
      ...(quantas ? [{ rotulo: 'Começa com', valor: `${soLinhas.slice(0, EXEMPLOS).map(emTexto).join('; ')}${quantas > EXEMPLOS ? '…' : ''}` }] : []),
      ...(r.total && emTexto(r.total) ? [{ rotulo: 'Total', valor: emTexto(r.total) }] : []),
    ],
    avisos: [
      ...(r.escondidas ? [`${r.escondidas} coluna(s) ficam de fora: você não pode ver estes dados`] : []),
      ...(r.total && Object.values(r.total.motivos).some((m) => m === 'UNIDADES_MISTURADAS' || m === 'MOEDAS_MISTURADAS') ? ['o total junta unidades ou moedas diferentes e fica vazio: agrupe ou filtre por uma'] : []),
    ],
  };
};
