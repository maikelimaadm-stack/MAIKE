/**
 * O indicador que a pessoa criou (D-PROD-840): um relatório com `indicador`, lido no contrato dos indicadores do sistema. A
 * conta, a permissão, a comparação e o recorte são os mesmos; só a definição nasce do documento, a cada pedido.
 */
import { dataDoPeriodo } from '../../../../compartilhado/plataforma/leitura.js';
import { colunasDoIndicador, conferirRelatorio, metaEscrita, paraQuemAbre } from '../../../../compartilhado/plataforma/relatorios/index.js';
import { montarIndicadores } from './contratoIndicador.js';

/** O módulo do código dele. O módulo mostrado é o dos dados. */
export const DA_PESSOA = 'proprio';
const DE_ONDE = Object.freeze({ publicado: 'd', salvo: 's' });
/** @param {'publicado'|'salvo'} de @param {string} id */
export const codigoDoIndicador = (de, id) => `${DA_PESSOA}.${DE_ONDE[de]}_${id.toLowerCase()}`;

/** O relatório como esta pessoa abre, ou nada. @param {any} documento @param {any} existe */
const comoAbre = (documento, existe) => {
  const primeira = conferirRelatorio(documento, { existe, publicado: true });
  if (primeira.ok || !primeira.guardavel) return primeira.ok ? documento : null;
  const { doc } = paraQuemAbre(documento, existe);
  return conferirRelatorio(doc, { existe, publicado: true }).ok ? doc : null;
};
/** Só dinheiro, e não preço por litro. @param {any} g */
const soDinheiro = (g) => Boolean(g?.dinheiro) && Object.keys(g).length === 1;

/**
 * Os que dá para calcular; o relatório que não abre para esta pessoa, ou sem a coluna escolhida, fica de fora sem barulho.
 * @param {ReadonlyArray<{ id: string, documento: any }>} relatorios @param {'publicado'|'salvo'} de
 * @param {{ existe: any, catalogo: ReadonlyMap<string, any> }} o  `existe`: o que a pessoa vê
 * @returns {Map<string, import('./contratoIndicador.js').IndicadorPronto>}
 */
export const indicadoresDosRelatorios = (relatorios, de, { existe, catalogo }) => {
  const prontos = new Map();
  for (const { id, documento } of relatorios) {
    const doc = documento?.indicador ? comoAbre(documento, existe) : null;
    const coluna = doc?.indicador ? colunasDoIndicador(doc, existe).find((c) => c.id === doc.indicador.coluna) : null;
    if (!doc || !coluna) continue;
    const fonte = catalogo.get(doc.fonte);
    const padrao = { ...doc.periodo };
    delete padrao.campo;
    const codigo = codigoDoIndicador(de, id);
    const definicao = /** @type {any} */ ({
      id: codigo, modulo: fonte.modulo, proprio: true, nome: doc.nome, descricao: doc.descricao || `${coluna.nome}, do relatório "${doc.nome}".`, versao: 1,
      casas: soDinheiro(coluna.grandeza) ? 'moeda' : coluna.casas, ...(coluna.unidade ? { unidade: coluna.unidade } : {}), formula: coluna.formula, ...(coluna.somados.length ? { unidades: { somados: coluna.somados, mostra: coluna.unidade_de } } : {}),
      tabelas: { linhas: { fonte: doc.fonte, ...(doc.se ? { onde: doc.se } : {}), ...(doc.periodo ? { data: dataDoPeriodo(fonte, doc.periodo)?.id } : fonte.natureza === 'fato' ? { ler: 'tudo' } : {}), ...(Object.keys(doc.recorte ?? {}).length ? { recorte: doc.recorte } : {}) } },
      ...(doc.periodo ? { periodo: { padrao, comparar_ate_hoje: true } } : {}), ...(metaEscrita(doc.indicador) ? { objetivo: metaEscrita(doc.indicador) } : {}), relatorio: { de, id },
    });
    prontos.set(codigo, montarIndicadores([definicao], catalogo).get(codigo));
  }
  return prontos;
};
