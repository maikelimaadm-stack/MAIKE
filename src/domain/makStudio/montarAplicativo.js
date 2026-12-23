/** MAK Studio (D-PROD-812) — montar o aplicativo pela tela: só se traduz a escolha da pessoa para as alterações da lista fechada. */
import { t } from '@/lib/i18n';
import { CATALOGO_DO_MAIKE } from '../../../compartilhado/makStudio/hospedeiro/maike.js';
import { LIMITES, novoIdDe } from '../../../compartilhado/makStudio/constantes.js';

/** @typedef {ReadonlyMap<string, { nome: string, publicado: boolean }>} Modulos */
const MODULO = 'modulo:';
const TELA = 'tela:';
export const LIMITE_DE_ATALHOS = 6;

/** Como se chama o que o item abre. @param {any} item @param {Modulos} modulos @param {string} [aberto] o nome do módulo que está na mesa */
export const nomeDoItem = (item, modulos, aberto) => String(item.rotulo ?? (item.tela ? CATALOGO_DO_MAIKE.telas[item.tela]?.nome : modulos.get(item.modulo)?.nome ?? aberto) ?? t('studio.moduloRetirado', 'Módulo retirado'));

/** O que ainda pode entrar: os módulos já publicados e as telas do sistema. @param {any} app @param {Modulos} modulos @returns {Array<{ value: string, label: string }>} */
export const oQuePodeEntrar = (app, modulos) => {
  const itens = app.itens ?? [];
  if (itens.length >= LIMITES.itensDoAplicativo) return [];
  return [
    ...[...modulos].filter(([id, m]) => m.publicado && !itens.some((/** @type {any} */ i) => i.modulo === id)).map(([id, m]) => ({ value: MODULO + id, label: m.nome })),
    ...Object.entries(CATALOGO_DO_MAIKE.telas).filter(([id]) => !itens.some((/** @type {any} */ i) => i.tela === id)).map(([id, x]) => ({ value: TELA + id, label: x.nome })),
  ];
};
/** @param {any} app @param {string} escolha @param {Modulos} modulos */
export const incluirItem = (app, escolha, modulos) => {
  const doModulo = escolha.startsWith(MODULO);
  const destino = escolha.slice((doModulo ? MODULO : TELA).length);
  const nome = String(doModulo ? modulos.get(destino)?.nome : CATALOGO_DO_MAIKE.telas[destino]?.nome);
  return [
    { op: 'definir_item', item: { id: novoIdDe(nome, (app.itens ?? []).map((/** @type {any} */ i) => i.id), 'a'), [doModulo ? 'modulo' : 'tela']: destino } },
    // Com um item só, abrir nele era o único jeito: com o segundo, o início passa a aparecer, até a pessoa escolher outro.
    ...((app.itens ?? []).length === 1 && app.tela_inicial ? [{ op: 'definir_dados', dados: { tela_inicial: null } }] : []),
  ];
};
/** @param {any} app @param {string} id @param {-1|1} passo */
export const moverItem = (app, id, passo) => {
  const ordem = app.itens.map((/** @type {any} */ i) => i.id);
  const de = ordem.indexOf(id);
  ordem.splice(de, 1);
  ordem.splice(de + passo, 0, id);
  return [{ op: 'ordenar_itens', ordem }];
};
/** O atalho deste item, se houver. @param {any} app @param {any} item */
export const atalhoDoItem = (app, item) => (app.acoes_rapidas ?? []).find((/** @type {any} */ a) => a.item === item.id);
/** Módulo: o atalho já abre um lançamento; tela do sistema: abre a tela. @param {any} app @param {any} item @param {boolean} ligado */
export const porAtalho = (app, item, ligado) => (ligado
  ? [{ op: 'definir_acao_rapida', item: { id: novoIdDe(`atalho ${item.id}`, (app.acoes_rapidas ?? []).map((/** @type {any} */ a) => a.id), 'q'), item: item.id, acao: item.modulo ? 'novo' : 'abrir' } }]
  : (app.acoes_rapidas ?? []).filter((/** @type {any} */ a) => a.item === item.id).map((/** @type {any} */ a) => ({ op: 'remover_acao_rapida', id: a.id })));

/** Por quantos dias o que foi lançado fica no aparelho. @param {number|null} atual */
export const diasNoAparelho = (atual) => [...new Set([7, 30, 90, ...(atual ? [atual] : [])])].sort((a, b) => a - b).map((n) => ({ value: String(n), label: t('studio.ultimosDias', { one: 'Último dia', other: 'Últimos {{count}} dias' }, { count: n }) }))
  .concat({ value: 'tudo', label: t('studio.semLimiteDeDias', 'Sem limite de dias') });
