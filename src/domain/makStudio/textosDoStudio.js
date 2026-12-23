/** MAK Studio — como a definição se lê na tela: tipos, situação, condições, uso sem internet e o cartão da conversa. */
import { formatarMoeda, formatarNumero } from '@/lib/dinheiroDecimal';
import { dataHoraNaTela, diaNaTela } from '@/lib/regional/formato';
import { t } from '@/lib/i18n';
import { cartaoDaTela } from '@/domain/assistente/conversaDaTela';
import { CATALOGO_DO_MAIKE } from '../../../compartilhado/makStudio/hospedeiro/maike.js';
import { camposVivos, politicaOffline } from '../../../compartilhado/makStudio/definicao.js';
import { tipoDe, unidadeDoCampo } from '../../../compartilhado/makStudio/tipos.js';

/** @typedef {import('./listaDoStudio').SituacaoDaLinha} SituacaoDaLinha */
/** @type {Record<SituacaoDaLinha, string>} */
export const ROTULO_DA_SITUACAO = {
  get rascunho() { return t('studio.rascunho', 'Rascunho'); },
  get teste() { return t('studio.emTeste', 'Em teste'); },
  get publicado() { return t('studio.publicado', 'Publicado'); },
  get desativado() { return t('studio.desativado', 'Desativado'); },
  get arquivado() { return t('studio.arquivado', 'Arquivado'); },
};
/** Some quando a tela de Permissões tiver uma linha para cada módulo criado. Até lá, quem publica precisa saber. */
export const soOAdministrador = () => t('studio.soOAdministrador', 'Por enquanto, só o administrador da fazenda usa: liberar para outras pessoas em Permissões ainda não está pronto.');
/** O campo criado num cadastro só chega a quem o servidor ligou o Studio. */
export const soQuemTemOStudio = () => t('studio.soQuemTemOStudio', 'Por enquanto, só quem tem o MAK Studio ligado vê estes campos.');
/** O aplicativo com entrada própria ainda não existe; o módulo dele, sim. */
export const semEntradaDoAplicativo = () => t('studio.semEntradaDoAplicativo', 'O aplicativo ainda não tem uma entrada própria: por enquanto, cada módulo abre em Módulos criados, no menu.');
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
  get anexos() { return t('studio.fotos', 'Fotos'); },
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
  if (tipo?.base === 'data_hora') { const d = new Date(v); return Number.isNaN(d.getTime()) ? String(v) : dataHoraNaTela(d, { dateStyle: 'short', timeStyle: 'short' }); }
  if (tipo?.base === 'periodo') return [v.de, v.ate].filter(Boolean).map((x) => diaNaTela(String(x))).join(' – ');
  if (Array.isArray(v)) return v.map((x) => valorNaTela(c, x)).join(', ');
  return c?.opcoes?.find((/** @type {any} */ o) => o.id === v)?.rotulo ?? String(v?.rotulo ?? v);
};

/**
 * Uma condição em palavras. O que a tela não sabe dizer vira "condição própria", nunca some.
 * @param {any} cond @param {readonly Record<string, any>[]} campos @returns {string}
 */
export const condicaoEmPalavras = (cond, campos) => {
  const propria = t('studio.condicaoPropria', 'condição própria');
  if (!cond || typeof cond !== 'object') return propria;
  const junto = (/** @type {any[]} */ l, /** @type {string} */ com) => l.map((x) => condicaoEmPalavras(x, campos)).join(` ${com} `);
  if (Array.isArray(cond.e)) return junto(cond.e, t('studio.e', 'e'));
  if (Array.isArray(cond.ou)) return junto(cond.ou, t('studio.ou', 'ou'));
  const c = campos.find((x) => x.id === cond.campo);
  if (!c) return propria;
  const [campo, valor] = [String(c.rotulo), typeof cond.valor === 'object' && cond.valor !== null && !Array.isArray(cond.valor) ? '' : valorNaTela(c, cond.valor)];
  switch (cond.op) {
    case 'maior': return t('studio.acimaDe', '{{campo}} acima de {{valor}}', { campo, valor });
    case 'maior_igual': return t('studio.aPartirDe', '{{campo}} a partir de {{valor}}', { campo, valor });
    case 'menor': return t('studio.abaixoDe', '{{campo}} abaixo de {{valor}}', { campo, valor });
    case 'menor_igual': return t('studio.ate', '{{campo}} até {{valor}}', { campo, valor });
    case 'igual': return t('studio.igualA', '{{campo}} é {{valor}}', { campo, valor });
    case 'diferente': return t('studio.diferenteDe', '{{campo}} não é {{valor}}', { campo, valor });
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
/** @param {Record<string, any>|null|undefined} def @returns {any[]} */
export const efeitosLigados = (def) => (def?.integracoes ?? []).filter((/** @type {any} */ x) => x.ativa !== false);

/** Os campos que não havia em `base`. @param {Record<string, any>} def @param {Record<string, any>|null} base */
export const camposNovosDesde = (def, base) => { const antes = new Set(camposVivos(base ?? { campos: [] }).map((c) => c.id)); return base ? camposVivos(def).filter((c) => !antes.has(c.id)) : []; };

/**
 * O cartão que a conversa mostra para a pessoa conferir antes de guardar.
 * @param {{ modulo: Record<string, any>|null, aplicativo: Record<string, any>|null, base: Record<string, any>|null, falta: string[] }} p
 */
export const cartaoDaProposta = ({ modulo, aplicativo, base, falta }) => {
  const linhas = [];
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
    for (const x of efeitosLigados(modulo)) linha(nomeDoEfeito(x.tipo), CATALOGO_DO_MAIKE.integracoes[x.tipo]?.modo === 'proposta' ? t('studio.prontaParaConfirmar', 'Fica pronta para alguém confirmar') : t('studio.soSimulada', 'Só simulada'));
  }
  if (falta.length) linha(t('studio.faltaParaPublicar', 'Falta para publicar'), falta.slice(0, 3).join('; '));
  return cartaoDaTela({
    titulo: String((modulo ?? aplicativo)?.nome ?? ''), resumo: t('studio.ficaComoRascunho', 'Fica como rascunho até você tocar em Publicar.'), linhas,
    chamada: t('studio.confiraEConfirme', 'Confira e confirme para salvar o rascunho.'), feito: t('studio.salvoFaltaTestar', 'Salvo como rascunho. Falta testar para lançar'),
  });
};
