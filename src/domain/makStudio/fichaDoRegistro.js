/** MAK Studio (D-PROD-779) — a ficha impressa de um registro: o que vai no papel, sem desenho. */
import { t } from '@/lib/i18n';
import { opcoesComCor, situacaoDoRegistro, valorNoRegistro } from './usoNaTela';
import { campoDe, camposVivos } from '../../../compartilhado/makStudio/definicao.js';
import { formularioDoRegistro } from '../../../compartilhado/makStudio/tela.js';
import { ehDocumento, tipoDe, vazio } from '../../../compartilhado/makStudio/tipos.js';

/**
 * @typedef {{ arquivo_id: string, mime: string }} Arquivo
 * @typedef {{ id: string, rotulo: string, texto: string, arquivos: Arquivo[]|null, assinatura: boolean, comCor?: { campo: Record<string, any>, valor: any } }} CampoDaFicha
 * @typedef {{ id: string, rotulo: string, colunas: Array<{ id: string, rotulo: string, numero: boolean }>, linhas: string[][], totais: Array<{ rotulo: string, texto: string }> }} ListaDaFicha
 * @typedef {{ titulo: string, situacao: string, motivo: string|null, teste: boolean, partes: Array<{ id: string, rotulo: string|null, campos: CampoDaFicha[], listas: ListaDaFicha[] }>, arquivos: Arquivo[] }} Ficha
 */

/** Um valor por extenso: no papel, a posição são as coordenadas. @param {Record<string, any>|undefined} c @param {any} v */
const noPapel = (c, v) => (tipoDe(c?.tipo)?.base === 'gps' && v ? `${v.lat}, ${v.lng}` : valorNoRegistro(c, v));
const ehNumero = (/** @type {any} */ c) => tipoDe(c?.tipo)?.base === 'numero';

/**
 * A lista de itens como tabela. Coluna que nenhum item mostra não sai; os totais são os que o módulo tem e a pessoa vê.
 * @param {Record<string, any>} def @param {any} campo @param {Map<string, any>} aVista @returns {ListaDaFicha}
 */
const listaDaFicha = (def, campo, aVista) => {
  const doItem = new Map((campoDe(def, campo.id)?.campos ?? []).map((/** @type {any} */ f) => [f.id, f]));
  const mostra = new Set(campo.itens.flatMap((/** @type {any} */ l) => l.campos.map((/** @type {any} */ f) => f.id)));
  const colunas = campo.colunas.filter((/** @type {any} */ c) => mostra.has(c.id)).map((/** @type {any} */ c) => ({ id: c.id, rotulo: c.rotulo, numero: ehNumero(doItem.get(c.id)) }));
  return {
    id: campo.id, rotulo: campo.rotulo, colunas,
    linhas: campo.itens.map((/** @type {any} */ l) => { const valores = new Map(l.campos.map((/** @type {any} */ f) => [f.id, f.valor])); return colunas.map((/** @type {any} */ c) => noPapel(doItem.get(c.id), valores.get(c.id))); }),
    totais: camposVivos(def).filter((c) => c.tipo === 'totalizador' && c.total?.itens === campo.id && aVista.has(c.id)).map((c) => ({ rotulo: c.rotulo, texto: noPapel(c, aVista.get(c.id).valor) })),
  };
};

/**
 * A ficha de um registro como ESTA pessoa o vê: os mesmos grupos de acesso, condições e contas da tela.
 * @param {Record<string, any>} def @param {any} registro @param {import('../../../compartilhado/makStudio/registro.js').ContextoDoRegistro} contexto @param {'teste'|'real'} ambiente @returns {Ficha}
 */
export const fichaDoRegistro = (def, registro, contexto, ambiente) => {
  const { secoes } = formularioDoRegistro(def, { registro, contexto, acoes: [] });
  const aVista = new Map(secoes.flatMap((/** @type {any} */ s) => s.grupos.flat()).map((/** @type {any} */ c) => [c.id, c]));
  const partes = secoes.map((/** @type {any} */ s) => {
    const todos = /** @type {any[]} */ (s.grupos.flat());
    return {
      id: s.id, rotulo: s.rotulo,
      campos: todos.filter((c) => !c.itens).map((c) => {
        // O documento não se desenha na folha: vai o nome dele.
        const arquivos = tipoDe(c.tipo)?.base === 'arquivos' && !ehDocumento(c) && !vazio(c.valor) ? c.valor : null;
        return { id: c.id, rotulo: c.rotulo, texto: arquivos ? '' : c.controle === 'numero_automatico' ? String(c.valor ?? '') : noPapel(campoDe(def, c.id), c.valor), arquivos, assinatura: c.controle === 'assinatura', ...(opcoesComCor(c, c.valor) ? { comCor: { campo: c, valor: c.valor } } : {}) };
      }),
      listas: todos.filter((c) => c.itens).map((c) => listaDaFicha(def, c, aVista)),
    };
  });
  return {
    titulo: registro.numero ? t('studio.fichaNumero', '{{modulo}} nº {{numero}}', { modulo: def.nome, numero: registro.numero }) : t('studio.fichaSemNumero', '{{modulo}} (ainda sem número)', { modulo: def.nome }),
    situacao: situacaoDoRegistro(registro).rotulo, motivo: ['recusado', 'cancelado'].includes(registro.situacao) ? registro.motivo ?? null : null, teste: ambiente === 'teste',
    partes, arquivos: partes.flatMap((/** @type {any} */ p) => p.campos.flatMap((/** @type {any} */ c) => c.arquivos ?? [])),
  };
};
