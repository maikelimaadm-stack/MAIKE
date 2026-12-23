/** MAK Studio (D-PROD-812) — o início de um aplicativo: os itens que esta pessoa abre, os atalhos, os números do dia e a sincronização em palavras. */
import { hojeNoFuso } from '@/lib/diaCivil';
import { t } from '@/lib/i18n';
import { nomesDoRegistro } from './usoNaTela';
import { somaDoCampo } from './visoes';
import { CATALOGO_DO_MAIKE } from '../../../compartilhado/makStudio/hospedeiro/maike.js';
import { listaDoModulo } from '../../../compartilhado/makStudio/tela.js';

/** @typedef {import('../../../compartilhado/makStudio/uso.js').Disponivel} Disponivel */
/** @typedef {{ enviar: number, parados: number, pessoa: number, fotos: number, ids: string[] }} NaFila @typedef {NaFila & { aprovar: number, registros: any[], guardada: boolean }} Resumo */
/** @typedef {{ id: string, nome: string, modulo?: Disponivel, tela?: string }} ItemNaTela */
/** @typedef {{ id: string, item: ItemNaTela, nova: boolean, rotulo: string }} AtalhoNaTela */

/** O nome de uma tela do sistema que o aplicativo abre. @param {string} tela */
export const nomeDaTela = (tela) => CATALOGO_DO_MAIKE.telas[tela]?.nome ?? tela;

/**
 * Os itens na ordem do aplicativo, só com o que esta pessoa abre.
 * @param {any} doc @param {Disponivel[]} disponiveis @param {(tela: string) => boolean} podeAbrir @returns {ItemNaTela[]}
 */
export const itensNaTela = (doc, disponiveis, podeAbrir) => (doc.itens ?? []).flatMap((/** @type {any} */ i) => {
  if (i.tela) return podeAbrir(i.tela) ? [{ id: i.id, nome: i.rotulo ?? nomeDaTela(i.tela), tela: i.tela }] : [];
  const modulo = disponiveis.find((d) => d.tipo === 'modulo' && d.id === i.modulo);
  return modulo ? [{ id: i.id, nome: i.rotulo ?? modulo.documento.nome_plural ?? modulo.documento.nome, modulo }] : [];
});

/** Os atalhos que esta pessoa pode usar: "Nova saída". @param {any} doc @param {ItemNaTela[]} itens @returns {AtalhoNaTela[]} */
export const atalhosNaTela = (doc, itens) => (doc.acoes_rapidas ?? []).flatMap((/** @type {any} */ a) => {
  const item = itens.find((i) => i.id === a.item);
  const nova = a.acao === 'novo' && Boolean(item?.modulo);
  if (!item || (nova && !item.modulo?.acoes.includes('novo'))) return [];
  return [{ id: a.id, item, nova, rotulo: a.rotulo ?? (nova ? nomesDoRegistro(/** @type {any} */ (item.modulo).documento).novo : item.nome) }];
});

/** "2 a enviar · 1 espera aprovação". @param {Pick<Resumo, 'enviar'|'aprovar'|'parados'>} r */
export const detalheDoItem = (r) => [
  r.parados ? t('studio.quantosDeAtencao', { one: '{{count}} precisa de atenção', other: '{{count}} precisam de atenção' }, { count: r.parados }) : '',
  r.enviar ? t('studio.quantosAEnviar', { one: '{{count}} a enviar', other: '{{count}} a enviar' }, { count: r.enviar }) : '',
  r.aprovar ? t('studio.quantosEsperamAprovacao', { one: '{{count}} espera aprovação', other: '{{count}} esperam aprovação' }, { count: r.aprovar }) : '',
].filter(Boolean).join(' · ') || t('studio.nadaPendente', 'Nada pendente');

/**
 * O que se lançou hoje num módulo, no dia da fazenda: quantos e as somas que a lista dele mostra. O cancelado não conta.
 * @param {Disponivel} modulo @param {Resumo} resumo @param {{ hoje: string, fuso?: string|null }} quem @returns {string} vazio sem nada hoje
 */
export const numerosDeHoje = (modulo, resumo, { hoje, fuso }) => {
  const def = modulo.documento;
  const deHoje = resumo.registros.filter((r) => r.situacao !== 'cancelado' && r.criado_em && hojeNoFuso(fuso, new Date(r.criado_em)) === hoje);
  if (!deHoje.length) return '';
  const { um, varios } = nomesDoRegistro(def);
  return [`${deHoje.length} ${deHoje.length === 1 ? um : varios}`, ...listaDoModulo(def, modulo.grupos ?? null).totais.map((/** @type {string} */ id) => somaDoCampo(def, id, deHoje)).filter((/** @type {any} */ x) => x.texto).map((/** @type {any} */ x) => `${x.rotulo}: ${x.texto}`)].join(' · ');
};

/** Depois de salvar: quando o que ficou no aparelho sobe. @param {{ espera?: 'pessoa'|'wifi'|null, fotos_depois?: number }} r */
export const quandoSobe = (r) => (r.espera === 'pessoa' ? t('studio.sobeQuandoMandar', 'Sobe quando você tocar em Enviar agora.')
  : r.espera === 'wifi' ? t('studio.sobeNoWifi', 'Sobe quando o aparelho estiver no Wi-Fi.')
    : r.fotos_depois ? t('studio.arquivosSobemNoWifi', 'Os arquivos sobem quando o aparelho estiver no Wi-Fi.') : t('studio.sobeSozinho', 'Sobe quando o sinal voltar.'));

/**
 * Em que pé está a sincronização do aplicativo, e o que a pessoa pode mandar.
 * @param {NaFila[]} resumos @param {boolean} online @returns {{ texto: string, enviar: boolean, fotos: boolean, ids: string[] }}
 */
export const sincronizacaoEmPalavras = (resumos, online) => {
  const soma = (/** @type {'enviar'|'parados'|'pessoa'|'fotos'} */ k) => resumos.reduce((n, r) => n + r[k], 0);
  const [enviar, parados, pessoa, fotos] = [soma('enviar'), soma('parados'), soma('pessoa'), soma('fotos')];
  const frases = [
    parados ? t('studio.registrosDeAtencao', { one: '{{count}} registro precisa de atenção: abra o módulo e corrija.', other: '{{count}} registros precisam de atenção: abra o módulo e corrija.' }, { count: parados }) : '',
    pessoa ? t('studio.esperamVoceEnviar', { one: '{{count}} registro espera você tocar em Enviar agora.', other: '{{count}} registros esperam você tocar em Enviar agora.' }, { count: pessoa })
      : enviar ? online ? t('studio.registrosEnviando', { one: 'Enviando {{count}} registro.', other: 'Enviando {{count}} registros.' }, { count: enviar })
        : t('studio.registrosSobemDepois', { one: '{{count}} registro sobe quando o sinal voltar.', other: '{{count}} registros sobem quando o sinal voltar.' }, { count: enviar }) : '',
    fotos ? t('studio.arquivosEsperamWifi', { one: '{{count}} arquivo espera o Wi-Fi.', other: '{{count}} arquivos esperam o Wi-Fi.' }, { count: fotos }) : '',
  ].filter(Boolean);
  if (!frases.length) frases.push(t('studio.tudoEnviado', 'Tudo enviado.'));
  if (!online) frases.unshift(t('studio.semInternetPonto', 'Sem internet.'));
  return { texto: frases.join(' '), enviar: online && pessoa > 0, fotos: online && fotos > 0, ids: resumos.flatMap((r) => r.ids) };
};
