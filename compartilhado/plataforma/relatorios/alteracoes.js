/**
 * Relatório — a lista fechada de alterações sobre o rascunho: o único caminho de mudança, para a tela e para a conversa.
 * Cada operação só escreve a parte que ela nomeia; quem diz se ficou certo é a conferência.
 */
import { copia, criarAplicar, ehObjeto, recusar } from '../alteracoes.js';
import { idDoGrupo } from './definicao.js';
import { metasDe } from './indicador.js';

/** Uma lista de objetos, ou a recusa: o resto da lista de alterações conta com isso. @param {any} v @param {string} oque */
const listaDe = (v, oque) => { if (!Array.isArray(v) || !v.every(ehObjeto)) recusar(`${oque}: envie uma lista`); return v; };
const colunasDe = (/** @type {any} */ d) => (Array.isArray(d.colunas) ? d.colunas : []);
/** Sem nenhum, a chave sai do documento. @param {any} d @param {any[]} destaques */
const porDestaques = (d, destaques) => { if (destaques.length) d.destaques = destaques; else delete d.destaques; };
const semColuna = (/** @type {any} */ d, /** @type {string[]} */ ids) => {
  d.ordenar = (d.ordenar ?? []).filter((/** @type {any} */ o) => !ids.includes(o?.coluna));
  if (ids.includes(d.indicador?.coluna)) delete d.indicador;
  if (Array.isArray(d.destaques)) porDestaques(d, d.destaques.filter((/** @type {any} */ x) => !ids.includes(x?.coluna)));
  if (!Array.isArray(d.grafico?.colunas)) return;
  const colunas = d.grafico.colunas.filter((/** @type {string} */ x) => !ids.includes(x));
  if (colunas.length) d.grafico = { ...d.grafico, colunas }; else delete d.grafico;
};

/** @type {Readonly<Record<string, (d: any, a: any) => void>>} */
export const OPERACOES_DO_RELATORIO = Object.freeze({
  escolher_dados: (d, a) => {
    if (d.fonte !== a.fonte) { delete d.grafico; delete d.indicador; delete d.cruzar; delete d.destaques; }
    if (d.fonte !== a.fonte) Object.assign(d, { se: null, recorte: {}, grupos: [], colunas: [], ordenar: [], subtotais: false });
    // A data escolhida era da outra lista.
    if (d.fonte !== a.fonte && d.periodo?.campo) { const { campo: _sai, ...periodo } = d.periodo; d.periodo = periodo; }
    d.fonte = a.fonte;
  },
  definir_periodo: (d, a) => { d.periodo = a.periodo ?? null; d.comparar = a.comparar ?? null; },
  recortar: (d, a) => { d.recorte = a.recorte ?? {}; },
  definir_condicao: (d, a) => { d.se = a.condicao ?? null; },
  agrupar: (d, a) => {
    d.grupos = listaDe(a.grupos ?? [], 'grupos');
    if (d.cruzar && (d.grupos.length < 2 || !d.grupos.some((/** @type {any} */ g) => idDoGrupo(g) === d.cruzar))) delete d.cruzar;
    if (d.grupos.length < 2) d.subtotais = false;
    if (!d.grupos.length) delete d.grafico;
  },
  cruzar: (d, a) => {
    if (a.grupo === null || a.grupo === undefined) { delete d.cruzar; return; }
    d.cruzar = a.grupo;
    d.subtotais = false;
    // O que virou coluna já vem na ordem dele, e não ordena as linhas.
    d.ordenar = (d.ordenar ?? []).filter((/** @type {any} */ o) => o?.coluna !== a.grupo);
  },
  definir_colunas: (d, a) => {
    listaDe(a.colunas, 'colunas');
    const ficam = new Set(a.colunas.map((/** @type {any} */ c) => c?.id));
    semColuna(d, colunasDe(d).map((/** @type {any} */ c) => c.id).filter((/** @type {string} */ id) => !ficam.has(id)));
    d.colunas = a.colunas;
  },
  coluna: (d, a) => {
    if (!ehObjeto(a.coluna)) recusar('faltam os dados da coluna');
    const outras = colunasDe(d);
    const i = outras.findIndex((/** @type {any} */ c) => c.id === a.coluna.id);
    const resto = i < 0 ? outras : outras.filter((/** @type {any} */ c) => c.id !== a.coluna.id);
    const antes = a.antes_de === undefined ? -1 : resto.findIndex((/** @type {any} */ c) => c.id === a.antes_de);
    if (a.antes_de !== undefined && antes < 0) recusar(`a coluna não existe: ${a.antes_de}`);
    const onde = antes >= 0 ? antes : i >= 0 ? i : resto.length;
    d.colunas = [...resto.slice(0, onde), copia(a.coluna), ...resto.slice(onde)];
  },
  remover_coluna: (d, a) => {
    if (!colunasDe(d).some((/** @type {any} */ c) => c.id === a.id)) recusar(`a coluna não existe: ${a.id}`);
    d.colunas = colunasDe(d).filter((/** @type {any} */ c) => c.id !== a.id);
    semColuna(d, [a.id]);
  },
  ordenar: (d, a) => { d.ordenar = listaDe(a.por ?? [], 'por'); },
  mostrar: (d, a) => { for (const k of ['totais', 'subtotais', 'limite']) if (a[k] !== undefined) d[k] = a[k]; if (a.painel === true) d.painel = true; else if (a.painel !== undefined) delete d.painel; },
  definir_grafico: (d, a) => { if (a.grafico === null || a.grafico === undefined) delete d.grafico; else d.grafico = copia(a.grafico); },
  definir_indicador: (d, a) => { if (a.indicador === null || a.indicador === undefined) delete d.indicador; else d.indicador = copia(a.indicador); },
  destacar: (d, a) => { porDestaques(d, copia(listaDe(a.destaques ?? [], 'destaques'))); },
  escolher_indicadores: (d, a) => { if (!Array.isArray(a.ids ?? [])) recusar('ids: envie uma lista'); 
    d.indicadores = a.ids ?? [];
    // Quem só troca os indicadores não perde a meta dos que ficaram.
    if (a.metas !== undefined && a.metas !== null && !ehObjeto(a.metas)) recusar('metas: envie { indicador: { valor, quando } }');
    const metas = a.metas === null ? {} : Object.fromEntries(Object.entries({ ...metasDe(d.metas, d.indicadores).metas, ...a.metas }).filter(([, m]) => m !== null));
    if (Object.keys(metas).length) d.metas = copia(metas); else delete d.metas;
  },
});

/** As alterações explicadas para quem monta (tela ou IA). */
export const ALTERACOES_DO_RELATORIO = Object.freeze([
  { op: 'definir_dados', descricao: 'Muda nome e descrição', exemplo: { dados: { nome: 'Gastos por fornecedor', descricao: 'O que foi pago no mês' } } },
  { op: 'escolher_dados', descricao: 'Escolhe a lista de dados. Trocar de lista apaga filtro, grupos, colunas e ordem', exemplo: { fonte: 'financeiro.titulos' } },
  { op: 'definir_periodo', descricao: 'O período (nulo tira; `campo` escolhe outra data da lista, como a emissão no lugar do vencimento) e, se quiser, com que período comparar: periodo_anterior ou mesmo_periodo_ano_anterior', exemplo: { periodo: { tipo: 'mes_ate_hoje' }, comparar: 'periodo_anterior' } },
  { op: 'recortar', descricao: 'Só os registros de um cadastro (o id dele)', exemplo: { recorte: { bem_id: 'id-do-bem' } } },
  { op: 'definir_condicao', descricao: 'O filtro: regras { campo, op, valor } em grupos e, ou, nao; nulo tira', exemplo: { condicao: { campo: 'direcao', op: 'igual', valor: 'PAGAR' } } },
  { op: 'agrupar', descricao: 'Uma linha por grupo; data aceita por dia, mes ou ano. Lista vazia volta a uma linha por registro', exemplo: { grupos: [{ campo: 'parceiro' }, { campo: 'vencimento', por: 'mes' }] } },
  { op: 'cruzar', descricao: 'Um dos grupos vira colunas: "custo por máquina, uma coluna para cada mês". Leva o id do grupo (o campo, ou campo_mes e campo_ano para a data junta); nulo volta tudo a linhas. Pede outro grupo para as linhas, sem subtotal nem acumulado, e até 3 números', exemplo: { grupo: 'vencimento_mes' } },
  { op: 'definir_colunas', descricao: 'Troca todas as colunas, na ordem. Na lista: { id, campo, total? } ou { id, nome, formula, total? }. No agrupado: { id, conta, campo?, peso? } (soma, media, media_ponderada, contagem, contagem_distinta, minimo, maximo), { id, nome, formula } entre as colunas de antes, e { id, percentual | acumulado | anterior | variacao: id de uma coluna de antes }', exemplo: { colunas: [{ id: 'total', nome: 'Total', conta: 'soma', campo: 'valor' }, { id: 'parte', nome: '% do total', percentual: 'total' }] } },
  { op: 'coluna', descricao: 'Cria ou troca uma coluna, no mesmo lugar ou antes de outra', exemplo: { coluna: { id: 'quantos', nome: 'Títulos', conta: 'contagem' }, antes_de: 'total' } },
  { op: 'remover_coluna', descricao: 'Tira uma coluna', exemplo: { id: 'parte' } },
  { op: 'ordenar', descricao: 'A ordem das linhas: coluna ou campo de grupo, cresce ou decresce', exemplo: { por: [{ coluna: 'total', sentido: 'decresce' }] } },
  { op: 'mostrar', descricao: 'Total no fim, subtotal do primeiro grupo e só as primeiras linhas (nulo = todas; o total continua sendo de tudo). `painel`: aparece no painel dessa lista de dados', exemplo: { totais: true, subtotais: false, limite: 20, painel: true } },
  { op: 'definir_grafico', descricao: 'Desenha o relatório agrupado: colunas, barras, linha (para datas) ou pizza (uma coluna que se soma). O primeiro grupo é o eixo; com dois, o segundo separa as cores de uma coluna só. Nulo tira', exemplo: { grafico: { tipo: 'colunas', colunas: ['total'] } } },
  { op: 'definir_indicador', descricao: 'O total de uma coluna vira um indicador da pessoa, com o filtro e o período deste relatório, para ver na lista de indicadores e usar em automação. `meta`: { valor, quando: ate (não passar) ou a_partir (chegar lá) }. Nulo tira', exemplo: { indicador: { coluna: 'total', meta: { valor: '5000', quando: 'ate' } } } },
  { op: 'destacar', descricao: 'Dá cor ao número de uma coluna em cada linha: verde, amarelo ou vermelho, a_partir de um valor ou abaixo dele; com mais de uma faixa, vale a mais perto do número. A lista vai inteira, e vazia tira tudo', exemplo: { destaques: [{ coluna: 'total', quando: 'a_partir', valor: '5000', cor: 'amarelo' }, { coluna: 'total', quando: 'a_partir', valor: '10000', cor: 'vermelho' }] } },
  { op: 'escolher_indicadores', descricao: 'Até 6 indicadores oficiais no alto, no mesmo período. `metas`, se quiser: a meta de cada um, { valor, quando: ate (não passar) ou a_partir (chegar lá) }; as que não vierem ficam como estão, e nulo tira uma', exemplo: { ids: ['estoque.valor'], metas: { 'estoque.valor': { valor: '50000', quando: 'ate' } } } },
]);

/** Tudo ou nada, numa cópia. */
export const aplicarNoRelatorio = criarAplicar(OPERACOES_DO_RELATORIO);
