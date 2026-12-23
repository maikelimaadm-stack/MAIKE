/**
 * O registro que a automação deixa pronto num módulo criado (D-PROD-803), na tela: de onde vem o valor de cada campo. Código
 * puro; quem confere é o mesmo de publicar.
 */
import { hojeNoFuso } from '@/lib/diaCivil';
import { t } from '@/lib/i18n';
import { corpoSugerido, erroDoValor, marcasDoTexto, moduloDaOperacao, serveNoCampo } from '../../../compartilhado/plataforma/automacoes/index.js';

/** @typedef {import('../../../compartilhado/plataforma/automacoes/lancamento.js').CampoDoLancamento} CampoDoLancamento */
/** De onde vem: vazio, um valor fixo, um texto, o dia, sim, não, `o:` uma opção ou `c:` um campo do que ela olha. */
export const ORIGEM = Object.freeze({ nada: '#nada', fixo: '#fixo', texto: '#texto', dia: '#dia', sim: '#sim', nao: '#nao' });

/** O nome de um código, como a pessoa o conhece. @param {any} c */
const nomeDaColuna = (c) => (c.id === 'registro' ? t('automation.esteRegistro', 'O registro que ela achou') : c.rotulo ?? String(c.nome).replace(/ \(código\)$/, ''));

/** @param {CampoDoLancamento} campo @param {readonly any[]} colunas @param {string|null} fonte @returns {Array<{ value: string, label: string }>} */
export const origensDoCampo = (campo, colunas, fonte) => {
  const fixo = { value: ORIGEM.fixo, label: t('automation.sempreOMesmo', 'Sempre o mesmo') };
  const [sim, nao] = [{ value: ORIGEM.sim, label: t('common.sim', 'Sim') }, { value: ORIGEM.nao, label: t('common.nao', 'Não') }];
  return [
    { value: ORIGEM.nada, label: campo.automatico ? t('automation.entraSozinho', 'O que o módulo já põe') : t('automation.naoPreencher', 'Deixar vazio') },
    ...(campo.especie === 'texto' ? [{ value: ORIGEM.texto, label: t('automation.escrever', 'Escrever') }] : []),
    ...(campo.especie === 'data' ? [{ value: ORIGEM.dia, label: t('automation.oDiaDela', 'O dia em que ela roda') }] : []),
    ...(campo.especie === 'logico' ? [sim, nao] : []),
    ...(campo.especie === 'opcao' ? (campo.opcoes ?? []).map((o) => ({ value: `o:${o.id}`, label: o.nome })) : []),
    ...(['numero', 'data', 'vinculo'].includes(campo.especie) ? [fixo] : []),
    ...colunas.filter((c) => serveNoCampo(campo, c, fonte)).map((c) => ({ value: `c:${c.id}`, label: c.id === 'registro' ? nomeDaColuna(c) : t('automation.doCampo', 'Do campo {{campo}}', { campo: nomeDaColuna(c) }) })),
  ];
};
/** @param {CampoDoLancamento} campo @param {any} v o valor guardado @returns {string} */
export const origemDoValor = (campo, v) => {
  if (v === undefined || v === null) return ORIGEM.nada;
  if (typeof v === 'object' && typeof v.campo === 'string') return `c:${v.campo}`;
  if (v.hoje === true) return ORIGEM.dia;
  if (campo.especie === 'texto') return ORIGEM.texto;
  if (campo.especie === 'logico') return v ? ORIGEM.sim : ORIGEM.nao;
  return campo.especie === 'opcao' ? `o:${v}` : ORIGEM.fixo;
};
/** O valor com que uma origem começa; `undefined`: o campo sai. @param {CampoDoLancamento} campo @param {string} origem */
export const valorDaOrigem = (campo, origem) => {
  if (origem === ORIGEM.nada) return undefined;
  if (origem.startsWith('c:')) return { campo: origem.slice(2) };
  if (origem.startsWith('o:')) return origem.slice(2);
  if (origem === ORIGEM.sim || origem === ORIGEM.nao) return origem === ORIGEM.sim;
  if (origem === ORIGEM.dia) return { hoje: true };
  if (origem === ORIGEM.texto) return { texto: '' };
  return campo.especie === 'data' ? hojeNoFuso(undefined) : campo.especie === 'numero' ? '' : { id: '', rotulo: '' };
};
/** O corpo com um campo mudado, na ordem do módulo. @param {Record<string, CampoDoLancamento>} campos @param {Record<string, any>} corpo @param {string} id @param {any} valor */
export const comValor = (campos, corpo, id, valor) => {
  const novo = { ...corpo, [id]: valor };
  return Object.fromEntries(Object.keys(campos).filter((k) => novo[k] !== undefined).map((k) => [k, novo[k]]));
};
/** Os que aparecem: os obrigatórios e os que já têm valor; os outros entram por "Outro campo". @param {Record<string, CampoDoLancamento>} campos @param {Record<string, any>} corpo */
export const camposNaTela = (campos, corpo) => Object.entries(campos).filter(([id, c]) => c.obrigatorio || Object.hasOwn(corpo, id));
/** @param {Record<string, CampoDoLancamento>} campos @param {Record<string, any>} corpo */
export const camposQueFaltam = (campos, corpo) => Object.entries(campos).filter(([id, c]) => !c.obrigatorio && !Object.hasOwn(corpo, id));

/** Quantos valores são de campos que o módulo não tem mais, ou que esta pessoa não preenche. @param {Record<string, CampoDoLancamento>} campos @param {Record<string, any>} corpo */
export const sobramNoCorpo = (campos, corpo) => Object.keys(corpo).filter((id) => !Object.hasOwn(campos, id)).length;
/** Só o que ainda dá para preencher. @param {Record<string, CampoDoLancamento>} campos @param {Record<string, any>} corpo */
export const semOsQueSairam = (campos, corpo) => Object.fromEntries(Object.entries(corpo).filter(([id]) => Object.hasOwn(campos, id)));

/** Os módulos em que ela pode lançar, por nome. @param {any} existe @returns {Array<{ id: string, nome: string }>} */
export const modulosParaLancar = (existe) => Object.entries(existe?.operacoes ?? {}).filter(([, o]) => o.lanca_em && !o.impede).map(([id, o]) => ({ id, nome: String(o.lanca_em) })).sort((a, b) => a.nome.localeCompare(b.nome));
/** O registro novo, com o que os dados já respondem. @param {any} existe @param {string} operacao @param {readonly any[]} colunas @param {string|null} fonte */
export const registroNovo = (existe, operacao, colunas, fonte) => {
  const op = existe.operacoes[operacao];
  const quem = colunas.find((c) => c.tipo === 'texto' && !c.interno) ?? colunas.find((c) => c.id === 'dia');
  return { titulo: `${op.lanca_em}${quem ? `: {${quem.id}}` : ''}`.slice(0, 120), operacao, corpo: corpoSugerido(op.campos, colunas, fonte) };
};
/**
 * Depois de trocar o que ela olha: o que citava os dados antigos sai, o resto do registro fica. `null` se nada mudou.
 * @param {any} acao @param {any} op @param {readonly any[]} colunas @param {string|null} fonte @returns {{ titulo: string, corpo: Record<string, any> }|null}
 */
export const semOQueSumiu = (acao, op, colunas, fonte) => {
  const tem = (/** @type {string} */ id) => colunas.some((c) => c.id === id);
  const citaOutro = (/** @type {any} */ x) => marcasDoTexto(x).some((m) => !tem(m));
  const serve = (/** @type {string} */ k, /** @type {any} */ v) => Object.hasOwn(op.campos, k) && !(typeof v?.campo === 'string' && !tem(v.campo)) && !(typeof v?.texto === 'string' && citaOutro(v.texto)) && (typeof v?.campo !== 'string' || !erroDoValor(op.campos[k], v, colunas, fonte));
  const fica = Object.fromEntries(Object.entries(acao.corpo).filter(([k, v]) => serve(k, v)));
  const corpo = Object.keys(fica).length === Object.keys(acao.corpo).length ? fica : { ...corpoSugerido(op.campos, colunas, fonte), ...fica };
  const titulo = citaOutro(acao.titulo) ? registroNovo({ operacoes: { x: op } }, 'x', colunas, fonte).titulo : acao.titulo;
  return titulo === acao.titulo && JSON.stringify(corpo) === JSON.stringify(acao.corpo) ? null : { titulo, corpo };
};
export { moduloDaOperacao };
