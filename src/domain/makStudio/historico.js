/** MAK Studio (D-PROD-789) — o que aconteceu com um registro, em palavras: quem fez, o que mudou (de → para) e quando. */
import { dataHoraNaTela } from '@/lib/regional/formato';
import { t } from '@/lib/i18n';
import { valorNoRegistro } from './usoNaTela';
import { iguais } from '../../../compartilhado/makStudio/constantes.js';
import { campoDe } from '../../../compartilhado/makStudio/definicao.js';
import { tipoDe, vazio } from '../../../compartilhado/makStudio/tipos.js';

/** @typedef {import('../../../compartilhado/makStudio/servico/registros.js').Passo} Passo */
/** @type {Record<string, (nome: string) => string>} */
const FEITOS = {
  criar: (nome) => t('studio.histCriou', '{{nome}} criou', { nome }), alterar: (nome) => t('studio.histMudou', '{{nome}} mudou', { nome }),
  confirmar: (nome) => t('studio.histConfirmou', '{{nome}} confirmou', { nome }), pedir_aprovacao: (nome) => t('studio.histPediuAprovacao', '{{nome}} confirmou e pediu aprovação', { nome }),
  aprovar: (nome) => t('studio.histAprovou', '{{nome}} aprovou', { nome }), recusar: (nome) => t('studio.histRecusou', '{{nome}} recusou', { nome }),
  cancelar: (nome) => t('studio.histCancelou', '{{nome}} cancelou', { nome }), passar: (nome) => t('studio.histPassou', '{{nome}} passou de etapa', { nome }), excluir: (nome) => t('studio.histExcluiu', '{{nome}} excluiu', { nome }),
};
const hora = (/** @type {string} */ iso) => dataHoraNaTela(new Date(iso), { dateStyle: 'short', timeStyle: 'short' });

/** @param {Record<string, any>} c @param {any} v */
const texto = (c, v) => (tipoDe(c.tipo)?.base === 'gps' && v ? `${v.lat}, ${v.lng}` : valorNoRegistro(c, v)) || t('studio.histVazio', 'vazio');
/** "Quantidade: 3 → 4"; quando os dois lados se leem igual (outra foto, a mesma quantidade), só que mudou. @param {string} campo @param {Record<string, any>} c @param {any} de @param {any} para */
const troca = (campo, c, de, para) => {
  const [antes, depois] = [texto(c, de), texto(c, para)];
  return antes === depois ? soMudou(campo) : `${campo}: ${antes} → ${depois}`;
};
const soMudou = (/** @type {string} */ campo) => t('studio.histSoMudou', '{{campo}} mudou', { campo });

/** O que mudou numa lista de itens, item a item. @param {Record<string, any>} c @param {any[]} de @param {any[]} para @returns {string[]} */
const daLista = (c, de, para) => {
  const campos = /** @type {Array<Record<string, any>>} */ (c.campos ?? []);
  const oItem = (/** @type {any} */ l) => campos.filter((f) => !vazio(l.valores?.[f.id])).map((f) => texto(f, l.valores[f.id])).join(', ') || t('studio.histVazio', 'vazio');
  const eram = new Map(de.map((l) => [l.linha_id, l]));
  const sao = new Set(para.map((l) => l.linha_id));
  const linhas = [
    ...para.flatMap((l, i) => {
      const era = eram.get(l.linha_id);
      if (!era) return [t('studio.histItemEntrou', '{{lista}}: entrou {{item}}', { lista: c.rotulo, item: oItem(l) })];
      return campos.filter((f) => !iguais(era.valores?.[f.id] ?? null, l.valores?.[f.id] ?? null))
        .map((f) => troca(t('studio.histNoItem', '{{lista}}, item {{numero}}, {{campo}}', { lista: c.rotulo, numero: i + 1, campo: f.rotulo }), f, era.valores?.[f.id], l.valores?.[f.id]));
    }),
    ...de.filter((l) => !sao.has(l.linha_id)).map((l) => t('studio.histItemSaiu', '{{lista}}: saiu {{item}}', { lista: c.rotulo, item: oItem(l) })),
  ];
  return linhas.length ? linhas : [soMudou(c.rotulo)];
};

/**
 * Um passo como a tela o mostra. @param {Record<string, any>} def @param {Passo} p
 * @returns {{ id: string, titulo: string, quando: string, linhas: string[] }}
 */
export const passoNaTela = (def, p) => ({
  id: p.id,
  titulo: (FEITOS[p.feito] ?? FEITOS.alterar)(p.quem ?? t('studio.histSistema', 'O sistema')),
  quando: p.feito_em ? t('studio.histChegouDepois', '{{quando}} no aparelho, recebido em {{chegou}}', { quando: hora(p.feito_em), chegou: hora(p.em) }) : hora(p.em),
  linhas: [
    ...(p.motivo ? [t('studio.motivoDado', 'Motivo: {{motivo}}', { motivo: p.motivo })] : []),
    ...p.mudancas.flatMap((m) => {
      const c = campoDe(def, m.campo);
      if (!c || c.oculto === true) return [];
      if (m.sem_valor) return [soMudou(c.rotulo)];
      return c.tipo === 'subtabela' ? daLista(c, m.de ?? [], m.para ?? []) : [troca(c.rotulo, c, m.de, m.para)];
    }),
  ],
});
