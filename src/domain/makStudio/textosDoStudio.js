/** MAK Studio — como a definição se lê na tela: tipos, situação, condições, uso sem internet e o cartão da conversa. */
import { formatarMoeda, formatarNumero } from '@/lib/dinheiroDecimal';
import { diaNaTela } from '@/lib/regional/formato';
import { horaDaFazenda } from './horaDaFazenda';
import { t } from '@/lib/i18n';
import { cartaoDaTela } from '@/domain/assistente/conversaDaTela';
import { CATALOGO_DO_MAIKE } from '../../../compartilhado/makStudio/hospedeiro/maike.js';
import { camposVivos, politicaOffline } from '../../../compartilhado/makStudio/definicao.js';
import { ondeSeUsa } from '../../../compartilhado/makStudio/ondeSeUsa.js';
import { ehDocumento, tipoDe, unidadeDoCampo } from '../../../compartilhado/makStudio/tipos.js';

/** @typedef {import('./listaDoStudio').SituacaoDaLinha} SituacaoDaLinha */
/** @type {Record<SituacaoDaLinha, string>} */
export const ROTULO_DA_SITUACAO = {
  get rascunho() { return t('studio.montando', 'Montando'); },
  get teste() { return t('studio.experimentando', 'Experimentando'); },
  get publicado() { return t('studio.emUso', 'Em uso'); },
  get desativado() { return t('studio.desativado', 'Desativado'); },
  get arquivado() { return t('studio.arquivado', 'Arquivado'); },
};
/** O módulo só chega a quem o servidor ligou o Studio; o que essa pessoa faz nele está em Permissões. */
export const quemUsaOModulo = () => t('studio.soQuemTemLigado', 'Por enquanto, só quem tem o MAK Studio ligado usa. O que cada pessoa vê e faz fica em Permissões.');
/** O campo criado num cadastro só chega a quem o servidor ligou o Studio. */
export const soQuemTemOStudio = () => t('studio.soQuemTemOStudio', 'Por enquanto, só quem tem o MAK Studio ligado vê estes campos.');
/** @type {Record<import('./listaDoStudio').LinhaDoStudio['tipo'], string>} */
export const ROTULO_DO_TIPO = {
  get modulo() { return t('studio.modulo', 'Módulo'); },
  get aplicativo() { return t('studio.aplicativo', 'Aplicativo'); },
  get modulo_e_aplicativo() { return t('studio.moduloEAplicativo', 'Módulo e aplicativo'); },
  get extensao() { return t('studio.camposDeCadastro', 'Campos de cadastro'); },
};
/** @type {Record<string, string>} */
export const ROTULO_DO_FUNCIONAMENTO = {
  get online() { return t('studio.soComInternet', 'Só com internet'); },
  get offline() { return t('studio.primeiroNoAparelho', 'Primeiro no aparelho'); },
  get hibrido() { return t('studio.comInternetEGuardaNoAparelho', 'Com internet, e guarda no aparelho quando ela cai'); },
};
/** @type {Record<string, string>} */
export const ROTULO_DA_PLATAFORMA = {
  get web() { return t('studio.site', 'Site'); }, android: 'Android', ios: 'iPhone / iPad',
};
/** @type {Record<string, string>} */
export const ROTULO_DA_ACAO_OFFLINE = {
  get consultar() { return t('studio.consultar', 'Consultar'); },
  get criar() { return t('studio.criar', 'Criar'); },
  get editar() { return t('studio.alterar', 'Alterar'); },
  get excluir() { return t('common.excluir', 'Excluir'); },
  get confirmar() { return t('common.confirmar', 'Confirmar'); },
  get anexos() { return t('studio.fotosEDocumentos', 'Fotos e documentos'); },
  get gps() { return t('studio.posicao', 'Posição'); },
};

/** De onde vem o que se escolhe, ou o tipo do campo: "Parceiros", "Data". @param {Record<string, any>} c @param {ReadonlyMap<string, { nome: string }>} [modulos] */
export const descricaoDoTipo = (c, modulos = new Map()) => {
  if (c.tipo !== 'vinculo') return tipoDe(c.tipo)?.nome ?? String(c.tipo);
  const alvo = String(c.alvo);
  return CATALOGO_DO_MAIKE.alvos[alvo]?.nome ?? modulos.get(alvo.replace(/^modulo:/, ''))?.nome ?? t('studio.cadastroRelacionado', 'Cadastro relacionado');
};

/** Um valor guardado, no formato da empresa. @param {Record<string, any>|undefined} c @param {any} v @returns {string} */
export const valorNaTela = (c, v) => {
  if (v === null || v === undefined || v === '') return '';
  const tipo = c && tipoDe(c.tipo);
  if (typeof v === 'boolean') return v ? t('common.sim', 'Sim') : t('common.nao', 'Não');
  if (tipo?.base === 'numero') {
    if (String(v).startsWith('-')) return `-${valorNaTela(c, String(v).slice(1))}`;
    if (unidadeDoCampo(/** @type {any} */ (c)) === 'moeda' || (c?.grandeza ?? tipo.grandeza) === 'dinheiro') return formatarMoeda(String(v));
    return `${formatarNumero(String(v))}${c?.unidade ? ` ${c.unidade}` : ''}`;
  }
  if (tipo?.base === 'data') return diaNaTela(String(v));
  if (tipo?.base === 'data_hora') { const d = new Date(v); return Number.isNaN(d.getTime()) ? String(v) : horaDaFazenda(d); }
  if (tipo?.base === 'periodo') return [v.de, v.ate].filter(Boolean).map((x) => diaNaTela(String(x))).join(' – ');
  // A assinatura e a foto se veem no registro; na lista, só se há.
  if (tipo?.base === 'arquivos' && ehDocumento(/** @type {any} */ (c))) return v.map((/** @type {any} */ x) => x?.nome ?? '').filter(Boolean).join(', ');
  if (tipo?.base === 'arquivos') return tipo.id === 'assinatura' ? (v.length ? t('studio.assinado', 'Assinado') : '') : v.length ? String(v.length) : '';
  if (Array.isArray(v)) return v.map((x) => valorNaTela(c, x)).join(', ');
  return c?.opcoes?.find((/** @type {any} */ o) => o.id === v)?.rotulo ?? String(v?.rotulo ?? v);
};

/** "hoje", "hoje mais 7 dias". @param {number} [dias] */
const hojeEmPalavras = (dias = 0) => (!dias ? t('studio.hojeMinusculo', 'hoje') : dias > 0
  ? t('studio.hojeMais', { one: 'hoje mais {{count}} dia', other: 'hoje mais {{count}} dias' }, { count: dias }) : t('studio.hojeMenos', { one: 'hoje menos {{count}} dia', other: 'hoje menos {{count}} dias' }, { count: -dias }));
/** "A, B ou C". @param {string[]} l */
const umOuOutro = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${t('studio.ou', 'ou')} ${l.at(-1)}`);

/**
 * Uma condição em palavras. O que a tela não sabe dizer vira "condição própria", nunca some.
 * @param {any} cond @param {readonly Record<string, any>[]} campos @param {(conta: any) => string} [conta] como se lê uma conta citada nela @returns {string}
 */
export const condicaoEmPalavras = (cond, campos, conta = () => t('studio.contaPropria', 'conta própria')) => {
  const propria = t('studio.condicaoPropria', 'condição própria');
  if (!cond || typeof cond !== 'object') return propria;
  const ler = (/** @type {any} */ x) => condicaoEmPalavras(x, campos, conta);
  // Um grupo dentro do outro vai entre parênteses: "(A ou B) e C" não é "A ou B e C".
  const junto = (/** @type {any[]} */ l, /** @type {string} */ com) => l.map((x) => ((x?.e ?? x?.ou)?.length > 1 && l.length > 1 ? `(${ler(x)})` : ler(x))).join(` ${com} `);
  if (Array.isArray(cond.e)) return junto(cond.e, t('studio.e', 'e'));
  if (Array.isArray(cond.ou)) return junto(cond.ou, t('studio.ou', 'ou'));
  if (cond.nao) return t('studio.naoE', 'não vale ({{condicao}})', { condicao: ler(cond.nao) });
  const c = campos.find((x) => x.id === cond.campo);
  if (!c && !cond.expressao) return propria;
  const campo = c ? String(c.rotulo) : conta(cond.expressao);
  const base = tipoDe(c?.tipo)?.base;
  const data = base === 'data' || base === 'data_hora';
  /** @param {any} v @returns {string} */
  const dito = (v) => {
    if (v?.hoje === true) return hojeEmPalavras(v.dias);
    if (v?.campo) return String(campos.find((x) => x.id === v.campo)?.rotulo ?? t('studio.campoRetirado', 'campo retirado'));
    if (v?.expressao) return conta(v.expressao);
    // A condição guarda só o código do cadastro.
    if (base === 'vinculo') return t('studio.cadastroJaEscolhido', 'um cadastro já escolhido');
    return valorNaTela(c, v);
  };
  if (cond.op === 'entre' && Array.isArray(cond.valor)) {
    const [de, ate] = cond.valor;
    if (de?.hoje && ate?.hoje && !de.dias && ate.dias > 0) return t('studio.campoNosProximosDias', { one: '{{campo}} de hoje até amanhã', other: '{{campo}} nos próximos {{count}} dias' }, { campo, count: ate.dias });
    if (de?.hoje && ate?.hoje && !ate.dias && de.dias < 0) return t('studio.campoNosUltimosDias', { one: '{{campo}} de ontem até hoje', other: '{{campo}} nos últimos {{count}} dias' }, { campo, count: -de.dias });
    return t('studio.campoEntre', '{{campo}} entre {{valor}} e {{ate}}', { campo, valor: dito(de), ate: dito(ate) });
  }
  if (base === 'logico' && typeof cond.valor === 'boolean') return t('studio.igualA', '{{campo}} é {{valor}}', { campo, valor: dito((cond.op === 'diferente') !== cond.valor) });
  const valor = cond.valor === undefined ? '' : Array.isArray(cond.valor) ? umOuOutro(cond.valor.map(dito)) : dito(cond.valor);
  switch (cond.op) {
    case 'maior': return data ? t('studio.depoisDe', '{{campo}} depois de {{valor}}', { campo, valor }) : t('studio.acimaDe', '{{campo}} acima de {{valor}}', { campo, valor });
    case 'maior_igual': return t('studio.aPartirDe', '{{campo}} a partir de {{valor}}', { campo, valor });
    case 'menor': return data ? t('studio.antesDe', '{{campo}} antes de {{valor}}', { campo, valor }) : t('studio.abaixoDe', '{{campo}} abaixo de {{valor}}', { campo, valor });
    case 'menor_igual': return t('studio.ate', '{{campo}} até {{valor}}', { campo, valor });
    case 'igual': case 'em': return t('studio.igualA', '{{campo}} é {{valor}}', { campo, valor });
    case 'diferente': case 'nao_em': return t('studio.diferenteDe', '{{campo}} não é {{valor}}', { campo, valor });
    case 'contem': return t('studio.contem', '{{campo}} contém {{valor}}', { campo, valor });
    case 'nao_contem': return t('studio.naoContem', '{{campo}} não contém {{valor}}', { campo, valor });
    case 'comeca_com': return t('studio.comecaCom', '{{campo}} começa com {{valor}}', { campo, valor });
    case 'vazio': return t('studio.semPreencher', '{{campo}} sem preencher', { campo });
    case 'nao_vazio': return t('studio.preenchido', '{{campo}} preenchido', { campo });
    default: return `${campo}: ${propria}`;
  }
};

/** "Valor total acima de R$ 10.000,00", "Sempre", ou nada sem aprovação. @param {Record<string, any>} def @returns {string|null} */
export const aprovacaoEmPalavras = (def) => {
  const a = def.fluxo?.aprovacao;
  if (!a) return null;
  return a.sempre ? t('studio.sempre', 'Sempre') : condicaoEmPalavras(a.quando, def.campos ?? []);
};

/** "Consultar, criar e alterar". @param {Record<string, any>} def */
export const semInternetEmPalavras = (def) => {
  const p = politicaOffline(def);
  const pode = /** @type {const} */ (['consultar', 'criar', 'editar', 'excluir', 'confirmar']).filter((k) => p[k]).map((k, i) => (i ? ROTULO_DA_ACAO_OFFLINE[k].toLowerCase() : ROTULO_DA_ACAO_OFFLINE[k]));
  if (!pode.length) return t('studio.nadaSemInternet', 'Nada: precisa de internet');
  return pode.length === 1 ? pode[0] : `${pode.slice(0, -1).join(', ')} ${t('studio.e', 'e')} ${pode.at(-1)}`;
};

/** @type {Record<string, string>} */
const NOME_DO_EFEITO = {
  get 'financeiro.receita'() { return t('studio.receitaNoFinanceiro', 'Receita no Financeiro'); },
  get 'financeiro.despesa'() { return t('studio.despesaNoFinanceiro', 'Despesa no Financeiro'); },
  get 'estoque.saida'() { return t('studio.saidaNoEstoque', 'Saída no Estoque'); },
  get 'manutencao.tarefa'() { return t('studio.tarefaDeManutencao', 'Tarefa de manutenção'); },
};
/** @param {string} tipo */
export const nomeDoEfeito = (tipo) => NOME_DO_EFEITO[tipo] ?? tipo;
/**
 * Onde o campo é usado, em palavras: "Valor total", a regra "Carga pesada". O nome do registro vai à parte.
 * @param {Record<string, any>} def @param {string} id
 */
export const usosEmPalavras = (def, id) => {
  const u = ondeSeUsa(def, id);
  return [
    ...u.campos.map((c) => `"${c.rotulo}"`), ...u.regras.map((r) => t('studio.aRegra', 'a regra "{{mensagem}}"', { mensagem: r.mensagem })),
    ...(u.aprovacao ? [t('studio.aAprovacao', 'a aprovação')] : []), ...(u.etapas ? [t('studio.asEtapas', 'as etapas do processo')] : []), ...u.integracoes.map((x) => nomeDoEfeito(x.tipo)),
  ].join(', ');
};
/** @param {Record<string, any>|null|undefined} def @returns {any[]} */
export const efeitosLigados = (def) => (def?.integracoes ?? []).filter((/** @type {any} */ x) => x.ativa !== false);

/** Os campos que não havia em `base`. @param {Record<string, any>} def @param {Record<string, any>|null} base */
export const camposNovosDesde = (def, base) => { const antes = new Set(camposVivos(base ?? { campos: [] }).map((c) => c.id)); return base ? camposVivos(def).filter((c) => !antes.has(c.id)) : []; };

/**
 * O cartão que a conversa mostra para a pessoa conferir antes de guardar.
 * @param {{ modulo: Record<string, any>|null, aplicativo: Record<string, any>|null, base: Record<string, any>|null, falta: string[], ligados?: readonly string[]|null }} p  `ligados`: o que já é de verdade nesta conta; sem saber (módulo que ainda não foi guardado), o cartão diz que se confere ao salvar
 */
export const cartaoDaProposta = ({ modulo, aplicativo, base, falta, ligados = null }) => {
  const linhas = [];
  const comoVale = (/** @type {string} */ tipo) => {
    if (!ligados) return t('studio.valeAoSalvar', 'Ao salvar, o sistema diz se fica pronta para confirmar ou se é só simulada');
    return ligados.includes(tipo) ? t('studio.prontaParaConfirmar', 'Fica pronta para alguém confirmar') : t('studio.soSimulada', 'Só simulada');
  };
  const linha = (/** @type {string} */ rotulo, /** @type {string} */ valor) => { linhas.push({ rotulo, valor }); };
  if (modulo) {
    const vivos = camposVivos(modulo);
    linha(t('studio.campos', 'Campos'), String(vivos.length));
    const novos = camposNovosDesde(modulo, base);
    if (novos.length) linha(novos.length === 1 ? t('studio.campoNovo', 'Campo novo') : t('studio.camposNovos', 'Campos novos'), novos.map((c) => `${c.rotulo} (${descricaoDoTipo(c)})`).join(', '));
    const fora = base ? camposVivos(base).filter((c) => !vivos.some((v) => v.id === c.id)) : [];
    if (fora.length) linha(t('studio.saemDoFormulario', 'Saem do formulário'), fora.map((c) => c.rotulo).join(', '));
    const aprovacao = aprovacaoEmPalavras(modulo);
    if (aprovacao) linha(t('studio.aprovacao', 'Aprovação'), aprovacao);
    const regras = (/** @type {any} */ d) => new Map((d?.regras ?? []).map((/** @type {any} */ r) => [r.id, JSON.stringify(r)]));
    const antes = regras(base);
    for (const r of modulo.regras ?? []) if (base && antes.get(r.id) !== JSON.stringify(r)) linha(r.entao === 'avisar' ? t('studio.avisa', 'Avisa') : t('studio.recusa', 'Recusa'), String(r.mensagem));
    linha(t('studio.semInternet', 'Sem internet'), semInternetEmPalavras(modulo));
    for (const x of efeitosLigados(modulo)) linha(nomeDoEfeito(x.tipo), comoVale(x.tipo));
  }
  if (falta.length) linha(t('studio.faltaParaPublicar', 'Falta para publicar'), falta.slice(0, 3).join('; '));
  return cartaoDaTela({
    titulo: String((modulo ?? aplicativo)?.nome ?? ''), resumo: t('studio.ficaComoRascunho', 'Fica como rascunho até você tocar em Publicar.'), linhas,
    chamada: t('studio.confiraEConfirme', 'Confira e confirme para salvar o rascunho.'), feito: t('studio.salvoFaltaTestar', 'Salvo como rascunho. Falta testar para lançar'),
  });
};
