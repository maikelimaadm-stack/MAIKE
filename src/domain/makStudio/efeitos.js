/**
 * O que um módulo criado faz noutro módulo (D-PROD-775 e D-PROD-813): que campos servem para cada informação e o que isso vira na
 * definição. Quem diz o que cada destino pede é o catálogo; aqui não há nome de campo escrito à mão.
 */
import { t } from '@/lib/i18n';
import { novoIdDe } from '../../../compartilhado/makStudio/constantes.js';
import { basesDaLigacao, camposVivos } from '../../../compartilhado/makStudio/definicao.js';
import { CATALOGO_DO_MAIKE } from '../../../compartilhado/makStudio/hospedeiro/maike.js';
import { medidaServe, unidadeGuardada } from '../../../compartilhado/makStudio/motor.js';
import { tipoDe } from '../../../compartilhado/makStudio/tipos.js';

/** @type {Record<string, string>} */
const NOME = {
  get produto() { return t('studio.produto', 'Produto'); }, get deposito() { return t('studio.deposito', 'Depósito'); },
  get quantidade() { return t('studio.quantidade', 'Quantidade'); }, get data() { return t('studio.data', 'Data'); },
  get motivo() { return t('studio.motivoDaSaida', 'Motivo da saída'); }, get unidade() { return t('studio.unidadeDaQuantidade', 'Unidade da quantidade'); },
  get maquina() { return t('studio.maquina', 'Máquina'); }, get oQueFazer() { return t('studio.oQueFazer', 'O que fazer'); }, get responsavel() { return t('studio.responsavel', 'Responsável'); },
  get tipo() { return t('studio.tipoDaManutencao', 'Tipo da manutenção'); }, get valor() { return t('studio.valor', 'Valor'); }, get vencimento() { return t('studio.vencimento', 'Vencimento'); },
  get descricao() { return t('studio.descricao', 'Descrição'); }, get parceiro() { return t('studio.parceiro', 'Parceiro'); }, get natureza() { return t('studio.categoriaFinanceira', 'Categoria financeira'); },
  get centro_custo() { return t('studio.centroDeCusto', 'Centro de custo'); }, get centro_resultado() { return t('studio.centroDeResultado', 'Centro de resultado'); },
};
/** O que acontece quando a informação fica sem campo. @type {Record<string, string>} */
const SEM_CAMPO = {
  get data() { return t('studio.oDiaDaConfirmacao', 'O dia da confirmação'); }, get vencimento() { return t('studio.oMesmoDia', 'O mesmo dia da data'); },
  get outro() { return t('studio.naoInformar', 'Não informar'); },
};
/** @type {Record<string, string>} */
const ESCOLHA = { get Corretiva() { return t('studio.corretiva', 'Corretiva'); }, get Preventiva() { return t('studio.preventiva', 'Preventiva'); } };

/** Só vem ligado sozinho o campo que diz no nome que é isso: outro texto não é a unidade. @type {Record<string, RegExp>} */
const SUGERE = { unidade: /^(unidade|medida)\b/i, vencimento: /venc/i, descricao: /descri|fazer|servi|defeito|problema|manuten/i };

/** @typedef {{ value: string, label: string, nome: string, comUnidade: boolean }} Opcao `comUnidade`: o número já diz a sua medida @typedef {{ itens?: string, campo: string }} DeOnde */
/** O campo na lista da janela: `c_x`, ou `c_lista.i_x` quando é de um item. @param {string} v @returns {DeOnde} */
const deOnde = (v) => { const [a, b] = v.split('.'); return b ? { itens: a, campo: b } : { campo: a }; };
/** Escrito aqui mesmo, ou de um campo: a janela guarda o campo com esta marca na frente. */
export const DO_CAMPO = 'campo:';
const semMarca = (/** @type {string} */ v) => (v.startsWith(DO_CAMPO) ? v.slice(DO_CAMPO.length) : v);
const noValor = (/** @type {any} */ l) => (l?.campo ? `${l.itens ? `${l.itens}.` : ''}${l.campo}` : '');
const listaDe = (/** @type {string} */ v) => (v.includes('.') ? v.split('.')[0] : '');

/**
 * As informações que o destino pede, cada uma com os campos do módulo que servem. `texto`: escreve-se aqui mesmo, ou sai de um campo;
 * `porItem`: sai do item sempre que outra do item também sai; `vazio`: o que vale sem campo.
 * @param {Record<string, any>} def @param {string} tipo
 */
export const informacoesDoEfeito = (def, tipo) => Object.entries(CATALOGO_DO_MAIKE.integracoes[tipo]?.parametros ?? {}).map(([id, p]) => {
  const vivos = camposVivos(def);
  /** @param {any[]} campos @returns {any[]} */
  const servem = (campos) => campos.filter((c) => basesDaLigacao(p).includes(String(tipoDe(c.tipo)?.base)) && c.multiplo !== true && (!p.alvo || c.alvo === p.alvo) && medidaServe(p.medida, campos, c));
  const obrigatorio = p.obrigatorio === true || p.para_lancar === true;
  /** @param {any[]} campos @param {any} [lista] @returns {Opcao[]} */
  const opcoes = (campos, lista) => servem(campos).map((c) => ({
    value: lista ? `${lista.id}.${c.id}` : String(c.id), nome: String(c.rotulo), comUnidade: p.base === 'numero' && Boolean(unidadeGuardada(campos, c)),
    label: lista ? t('studio.campoDeCadaItem', '{{campo}} (de cada item de {{lista}})', { campo: c.rotulo, lista: lista.rotulo }) : String(c.rotulo),
  }));
  return {
    id, nome: NOME[tipo === 'manutencao.tarefa' && id === 'descricao' ? 'oQueFazer' : id] ?? p.nome, obrigatorio, texto: ['texto', 'nome'].includes(p.base), porItem: p.por_item === true,
    vazio: obrigatorio || p.opcoes ? null : SEM_CAMPO[id] ?? SEM_CAMPO.outro, opcoes: p.opcoes?.map((o) => ({ value: o, label: ESCOLHA[o] ?? o })) ?? null,
    campos: [...opcoes(vivos), ...(p.no_item ? vivos.filter((c) => c.tipo === 'subtabela').flatMap((l) => opcoes(camposVivos(l), l)) : [])],
  };
});
/** De onde sai o que é da linha: do registro (''), ou da primeira lista que tem tudo. @param {ReturnType<typeof informacoesDoEfeito>} infos @returns {string|null} */
const lugarDasLinhas = (infos) => {
  const daLinha = infos.filter((i) => i.porItem);
  const lugares = ['', ...new Set(daLinha.flatMap((i) => i.campos.map((c) => listaDe(c.value))).filter(Boolean))];
  return lugares.find((l) => daLinha.every((i) => i.campos.some((c) => listaDe(c.value) === l))) ?? null;
};
/** O que falta criar no módulo antes de ligar. @param {ReturnType<typeof informacoesDoEfeito>} infos */
export const faltaParaOEfeito = (infos) => {
  const lugar = lugarDasLinhas(infos);
  return infos.filter((i) => i.obrigatorio && !i.texto && !i.campos.some((c) => !i.porItem || listaDe(c.value) === (lugar ?? ''))).map((i) => i.nome);
};
/** O que a janela mostra ao abrir: o que já está ligado e ainda serve ou, no começo, o primeiro campo que serve. @param {ReturnType<typeof informacoesDoEfeito>} infos @param {any} [item] @returns {Record<string, string>} */
export const escolhasDoEfeito = (infos, item) => {
  const lugar = lugarDasLinhas(infos) ?? '';
  return Object.fromEntries(infos.map((i) => {
    const ligado = item?.liga?.[i.id];
    // Campo retirado, ou de outro tipo: fica por escolher, em vez de seguir ligado sem ninguém ver.
    const doCampo = i.campos.find((c) => c.value === noValor(ligado))?.value;
    if (i.opcoes) return [i.id, String(ligado?.fixo ?? i.opcoes[0].value)];
    if (item) return [i.id, i.texto && doCampo ? `${DO_CAMPO}${doCampo}` : i.texto ? String(ligado?.fixo ?? '') : doCampo ?? ''];
    if (i.texto && !SUGERE[i.id]) return [i.id, ''];
    const candidatos = i.campos.filter((c) => (!i.porItem || listaDe(c.value) === lugar) && (!SUGERE[i.id] || SUGERE[i.id].test(c.nome)));
    const primeiro = (candidatos.find((c) => listaDe(c.value) === lugar) ?? (i.texto ? undefined : candidatos[0]))?.value;
    return [i.id, primeiro ? `${i.texto ? DO_CAMPO : ''}${primeiro}` : ''];
  }));
};
/** O que impede ligar com estas escolhas, em palavras, ou ''. @param {ReturnType<typeof informacoesDoEfeito>} infos @param {Record<string, string>} f */
export const problemaDasEscolhas = (infos, f) => {
  const vazio = infos.find((i) => i.obrigatorio && !f[i.id]);
  if (vazio) return t('studio.escolhaOCampoDe', 'Escolha o campo de {{nome}}.', { nome: vazio.nome });
  const listas = infos.map((i) => (i.texto && !f[i.id]?.startsWith(DO_CAMPO) ? '' : listaDe(semMarca(f[i.id] ?? '')))).filter(Boolean);
  if (new Set(listas).size > 1 || (listas.length && infos.some((i) => i.porItem && !listaDe(f[i.id])))) return t('studio.mesmaLista', 'O produto e a quantidade precisam sair do mesmo lugar: os dois do registro, ou os dois da mesma lista de itens.');
  if (f.unidade && infos.some((i) => i.campos.some((c) => c.comUnidade && c.value === f[i.id]))) return t('studio.jaTemUnidade', 'Esta quantidade já tem unidade no próprio campo. Deixe a unidade sem campo.');
  return '';
};

/**
 * O efeito ligado acontece na confirmação: sem ela, a confirmação é ligada junto.
 * @param {Record<string, any>} def @param {string} tipo @param {Record<string, string>} escolhas @param {any} [item] @returns {any[]}
 */
export const definirEfeito = (def, tipo, escolhas, item) => {
  const infos = informacoesDoEfeito(def, tipo);
  const liga = Object.fromEntries(infos.flatMap((i) => {
    const v = String(escolhas[i.id] ?? '').trim();
    if (!v) return [];
    if (i.texto && v.startsWith(DO_CAMPO)) return [[i.id, deOnde(semMarca(v))]];
    return [[i.id, i.texto || i.opcoes ? { fixo: v } : deOnde(v)]];
  }));
  // A desligada continua desligada: mudar de que campo sai cada informação não é ligar.
  const ligada = item?.ativa !== false;
  const id = item?.id ?? novoIdDe(tipo.replace('.', ' '), (def.integracoes ?? []).map((/** @type {any} */ x) => x.id), 'i');
  return [...(def.fluxo?.confirmacao === true || !ligada ? [] : [{ op: 'definir_fluxo', fluxo: { confirmacao: true } }]), { op: 'definir_integracao', item: { ...(item ?? { ativa: true }), id, tipo, liga } }];
};
