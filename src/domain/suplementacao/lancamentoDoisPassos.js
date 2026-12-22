/**
 * Lançar suplementação em 2 PASSOS — D-PROD-439 (fatia 3 da missão do cocho).
 * Funções PURAS: sem React, sem rede, sem storage e sem relógio ("hoje" entra
 * como parâmetro). Datas são texto 'AAAA-MM-DD'. Números em kg.
 *
 * PASSO 1 — o que encontrou no cocho (só em lançamento novo):
 *  - "Sobra no cocho (kg)" obrigatória e ≥ 0 (vírgula decimal aceita).
 *  - Sobra > 0 → destino: Manter no cocho · Descarte (quantidade + motivo) ·
 *    Devolver ao estoque (quantidade). A quantidade do destino vem com a sobra
 *    inteira (`quantidadeInicialDoDestino`), > 0 e ≤ sobra.
 *  - Sobra = 0 → "Acabou há quantos dias?" (0..60); o destino é ignorado.
 *  - "O cocho precisa de": Nada · Limpar · Consertar (vazio = Nada).
 *  `validarPasso1` devolve os campos da fatia 1 (D-PROD-437); nada é gravado.
 *  `sobra_kg` (o que FICA) = medida − descartada − devolvida, a mesma conta, na
 *  mesma ordem, que o servidor confere em `camposSobraLancamento.js`.
 *
 * PASSO 2 — abastecer: formulação padrão (`formulacaoPadraoDoCocho`), "volto
 * em quantos dias?" (`diasParaVoltarPadrao`, `limitarContador`), a linha de
 * contexto (`linhaDoCocho`), a situação da data (`situacaoDaData`,
 * `avisoAtrasado`), o texto da origem da sugestão (`textoOrigemDaSugestao`) e o
 * resumo da quantidade digitada (`resumoDaQuantidade`). As contas (ritmo,
 * sugestão, "dá para", "volte até") são as da fatia 2 (`contasDoCocho.js`).
 */

import { parseDecimalPtBR } from '@/domain/numeroPtBR';
import { diasEntre, ehDiaValido } from '@/lib/diaCivil';
import { daPara, ORIGEM_SUGESTAO, volteAte } from '@/domain/suplementacao/contasDoCocho';
import { diaEMesNaTela, juntarData, numeroNaTela } from '@/lib/regional/formato';
import { t } from '@/lib/i18n';

/** Destino da sobra encontrada no cocho. */
export const DESTINO_SOBRA = Object.freeze({ MANTER: 'MANTER', DESCARTE: 'DESCARTE', DEVOLVER: 'DEVOLVER' });
/** Motivos do descarte (os mesmos do servidor, fatia 1). */
export const MOTIVOS_DESCARTE = Object.freeze(['MOLHADO', 'EMPEDRADO', 'SUJO', 'MOFADO']);
/** Rótulo de cada motivo do descarte. */
export const ROTULO_MOTIVO_DESCARTE = Object.freeze({ get MOLHADO() { return t("livestock.molhado", "Molhado"); }, get EMPEDRADO() { return t("livestock.empedrado", "Empedrado"); }, get SUJO() { return t("livestock.sujo", "Sujo"); }, get MOFADO() { return t("livestock.mofado", "Mofado"); } });
/** "O cocho precisa de" (os mesmos do servidor, fatia 1). */
export const COCHO_PRECISA = Object.freeze(['NADA', 'LIMPAR', 'CONSERTAR']);
/** Rótulo de cada opção de "O cocho precisa de". */
export const ROTULO_COCHO_PRECISA = Object.freeze({ get NADA() { return t("livestock.nada", "Nada"); }, get LIMPAR() { return t("common.limpar", "Limpar"); }, get CONSERTAR() { return t("livestock.consertar", "Consertar"); } });
/** Máximo do contador "Acabou há quantos dias?". */
export const VAZIO_DIAS_MAX = 60;
/** Mínimo do contador "Volto ao cocho em quantos dias?". */
export const DIAS_VOLTAR_MIN = 1;
/** Máximo do contador "Volto ao cocho em quantos dias?". */
export const DIAS_VOLTAR_MAX = 60;
/** Padrão de "Volto ao cocho em quantos dias?" sem histórico nem prazo no cadastro. */
export const DIAS_VOLTAR_PADRAO = 7;

/** @typedef {'MANTER'|'DESCARTE'|'DEVOLVER'} DestinoSobra */
/** @typedef {'MOLHADO'|'EMPEDRADO'|'SUJO'|'MOFADO'} MotivoDescarte */
/** @typedef {'NADA'|'LIMPAR'|'CONSERTAR'} CochoPrecisa */
/** @typedef {'sobraKg'|'destino'|'quantidadeDestinoKg'|'motivoDescarte'|'vazioDias'} CampoPasso1 */
/**
 * @typedef {{
 *   sobra_medida_kg: number, sobra_descartada_kg: number|null, sobra_motivo_descarte: MotivoDescarte|null,
 *   sobra_devolvida_estoque_kg: number|null, vazio_dias: number|null, cocho_precisa: CochoPrecisa, sobra_kg: number
 * }} CamposPasso1
 */
/** @typedef {{ ok: true, campos: CamposPasso1 } | { ok: false, campo: CampoPasso1, erro: string }} ResultadoPasso1 */
/** @typedef {'invalida'|'futura'|'antes_do_ultimo'|'hoje'|'atrasado'} SituacaoDaData */

/** @param {unknown} v */
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** @param {number} v @param {number} casas */
const arred = (v, casas) => Number(v.toFixed(casas));
/** @param {number} n @param {string} singular @param {string} plural */
const plural = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;
/** Número com 1 casa e vírgula decimal (ex.: "62,8"). @param {number} v */
const umaCasa = (v) =>
  numeroNaTela(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** Kg com até 4 casas e vírgula decimal (ex.: "12,5"). @param {number} v */
const kgTexto = (v) => numeroNaTela(v, { maximumFractionDigits: 4 });
/** 'AAAA-MM-DD' → 'DD/MM'. @param {string} dia */
const diaMes = (dia) => diaEMesNaTela(dia.slice(8, 10), dia.slice(5, 7));
/** 'AAAA-MM-DD' → 'DD/MM/AAAA'; inválido → o texto como veio. @param {unknown} dia */
const diaMesAno = (dia) => (ehDiaValido(dia) ? juntarData(String(dia).slice(8, 10), String(dia).slice(5, 7), String(dia).slice(0, 4)) : String(dia ?? ''));
/** @param {unknown} v */
const texto = (v) => String(v ?? '').trim();

/**
 * Passo 1 → os campos da fatia 1. Strings como vêm do input (vírgula decimal aceita).
 *
 * Saída com sobra > 0: descartada e devolvida sempre números (0 no destino que
 * não foi escolhido; Manter → 0 e 0), motivo só no Descarte, `vazio_dias` null.
 * Saída com sobra = 0: descartada, devolvida e motivo null (o destino é
 * ignorado), `vazio_dias` inteiro 0..60. kg em 4 casas.
 * @param {{
 *   sobraKg?: unknown, destino?: unknown, quantidadeDestinoKg?: unknown,
 *   motivoDescarte?: unknown, vazioDias?: unknown, cochoPrecisa?: unknown
 * }} p
 * @returns {ResultadoPasso1}
 */
export function validarPasso1(p) {
  const { sobraKg, destino, quantidadeDestinoKg, motivoDescarte, vazioDias, cochoPrecisa } = p ?? {};
  /** @param {CampoPasso1} campo @param {string} erro @returns {ResultadoPasso1} */
  const recusa = (campo, erro) => ({ ok: false, campo, erro });

  if (texto(sobraKg) === '') return recusa('sobraKg', t("livestock.informeASobraNoCochoKg", "Informe a sobra no cocho (kg)."));
  const sobraLida = parseDecimalPtBR(sobraKg);
  if (sobraLida === null) return recusa('sobraKg', t("livestock.sobraInvalidaUseSoNumerosEx12", "Sobra inválida: use só números (ex.: 12,5)."));
  if (sobraLida < 0) return recusa('sobraKg', t("livestock.aSobraNaoPodeSerNegativa", "A sobra não pode ser negativa."));
  const medida = arred(sobraLida, 4);

  const precisa = /** @type {CochoPrecisa} */ (
    typeof cochoPrecisa === 'string' && COCHO_PRECISA.includes(cochoPrecisa) ? cochoPrecisa : 'NADA'
  );

  if (medida === 0) {
    const vazioTexto = texto(vazioDias);
    const vazio = vazioTexto === '' ? 0 : num(vazioTexto);
    if (vazio === null || !Number.isInteger(vazio) || vazio < 0 || vazio > VAZIO_DIAS_MAX) {
      return recusa('vazioDias', t("livestock.acabouHaQuantosDiasUseUmNumero", "Acabou há quantos dias? Use um número inteiro de 0 a {{VAZIO_DIAS_MAX}}.", { VAZIO_DIAS_MAX }));
    }
    return {
      ok: true,
      campos: {
        sobra_medida_kg: 0,
        sobra_descartada_kg: null,
        sobra_motivo_descarte: null,
        sobra_devolvida_estoque_kg: null,
        vazio_dias: vazio,
        cocho_precisa: precisa,
        sobra_kg: 0,
      },
    };
  }

  if (destino !== DESTINO_SOBRA.MANTER && destino !== DESTINO_SOBRA.DESCARTE && destino !== DESTINO_SOBRA.DEVOLVER) {
    return recusa('destino', t("livestock.escolhaODestinoDaSobra", "Escolha o destino da sobra."));
  }

  let descartada = 0;
  let devolvida = 0;
  /** @type {MotivoDescarte|null} */
  let motivo = null;
  if (destino !== DESTINO_SOBRA.MANTER) {
    const nome = destino === DESTINO_SOBRA.DESCARTE ? 'descartada' : 'devolvida';
    const qtdLida = parseDecimalPtBR(quantidadeDestinoKg);
    const qtd = qtdLida === null ? null : arred(qtdLida, 4);
    if (qtd === null || !(qtd > 0)) return recusa('quantidadeDestinoKg', t("livestock.informeAQuantidadeKg", "Informe a quantidade {{nome}} (kg).", { nome }));
    if (qtd > medida) {
      return recusa('quantidadeDestinoKg', t("livestock.aQuantidadeNaoPodePassarDaSobra", "A quantidade {{nome}} não pode passar da sobra ({{medida}} kg).", { nome, medida: kgTexto(medida) }));
    }
    if (destino === DESTINO_SOBRA.DESCARTE) {
      if (typeof motivoDescarte !== 'string' || !MOTIVOS_DESCARTE.includes(motivoDescarte)) {
        return recusa('motivoDescarte', t("livestock.escolhaOMotivoDoDescarte", "Escolha o motivo do descarte."));
      }
      motivo = /** @type {MotivoDescarte} */ (motivoDescarte);
      descartada = qtd;
    } else {
      devolvida = qtd;
    }
  }

  // A mesma conta, na mesma ordem, que o servidor confere (tolerância 1e-6).
  const fica = Math.max(0, arred(medida - descartada - devolvida, 4));
  return {
    ok: true,
    campos: {
      sobra_medida_kg: medida,
      sobra_descartada_kg: descartada,
      sobra_motivo_descarte: motivo,
      sobra_devolvida_estoque_kg: devolvida,
      vazio_dias: null,
      cocho_precisa: precisa,
      sobra_kg: fica,
    },
  };
}

/**
 * Quantidade que o campo do destino traz ao escolher Descarte/Devolver: a sobra
 * inteira, como foi digitada (sem espaços nas pontas).
 * @param {unknown} sobraKg
 * @returns {string}
 */
export function quantidadeInicialDoDestino(sobraKg) {
  return texto(sobraKg);
}

/** Nome comparável: sem espaços nas pontas, minúsculo. @param {unknown} v */
const nomeComparavel = (v) => texto(v).toLocaleLowerCase('pt-BR');

/**
 * Formulação padrão do passo 2: a do último abastecimento do cocho (se estiver
 * na lista) → a cujo produto tem o nome do produto padrão do cocho (só se for
 * UMA; nome comparado sem espaços nas pontas e sem diferença de maiúsculas) →
 * a única da lista → ''.
 * @param {{
 *   formulacoes?: Array<{ id: unknown, produto_id?: unknown, produto_nome?: unknown }>,
 *   ultimoEvento?: { formulacao_id?: unknown }|null,
 *   produtoPadraoNome?: string|null,
 *   nomeDoProduto?: (formulacao: any) => string
 * }} p
 * @returns {string}
 */
export function formulacaoPadraoDoCocho(p) {
  const { formulacoes, ultimoEvento = null, produtoPadraoNome = null, nomeDoProduto } = p ?? {};
  const lista = (Array.isArray(formulacoes) ? formulacoes : []).filter((f) => f && texto(f.id) !== '');
  const ultimaId = texto(ultimoEvento?.formulacao_id);
  if (ultimaId && lista.some((f) => texto(f.id) === ultimaId)) return ultimaId;

  const padrao = nomeComparavel(produtoPadraoNome);
  if (padrao) {
    const nome = typeof nomeDoProduto === 'function' ? nomeDoProduto : (/** @type {any} */ f) => f?.produto_nome;
    const doPadrao = lista.filter((f) => nomeComparavel(nome(f)) === padrao);
    if (doPadrao.length === 1) return texto(doPadrao[0].id);
  }

  return lista.length === 1 ? texto(lista[0].id) : '';
}

/**
 * Contador: inteiro (arredondado) dentro de [min, max]; inválido → min.
 * @param {unknown} valor
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function limitarContador(valor, min, max) {
  const n = num(valor);
  if (n === null) return min;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/**
 * "Volto ao cocho em quantos dias?" padrão: média dos intervalos entre os
 * últimos 4 abastecimentos ATIVOS do cocho (até 3 intervalos; com 2–3 datas usa
 * os que houver), arredondada ao inteiro mais próximo (,5 sobe); sem ≥ 2 datas →
 * prazo do cadastro (≥ 1, arredondado) → 7. Sempre limitado a 1..60. Datas
 * 'AAAA-MM-DD' em qualquer ordem; repetidas contam uma vez; inválidas ignoradas.
 * @param {{ datasAbastecimentos?: unknown[], prazoCadastro?: number|null }} p
 * @returns {number}
 */
export function diasParaVoltarPadrao(p) {
  const { datasAbastecimentos, prazoCadastro = null } = p ?? {};
  const datas = [...new Set((Array.isArray(datasAbastecimentos) ? datasAbastecimentos : []).filter(ehDiaValido).map(String))]
    .sort()
    .slice(-4);
  if (datas.length >= 2) {
    // Média dos intervalos consecutivos = (última − primeira) ÷ nº de intervalos.
    const total = /** @type {number} */ (diasEntre(datas[0], datas[datas.length - 1]));
    return limitarContador(total / (datas.length - 1), DIAS_VOLTAR_MIN, DIAS_VOLTAR_MAX);
  }
  const prazo = num(prazoCadastro);
  if (prazo !== null && prazo >= 1) return limitarContador(prazo, DIAS_VOLTAR_MIN, DIAS_VOLTAR_MAX);
  return DIAS_VOLTAR_PADRAO;
}

/**
 * Linha de contexto do passo 2:
 *  1 pasto:   "Pasto 07 · 120 animais · consomem ~62,8 kg/dia"
 *  2+ pastos: "Pasto 07 + Pasto 08 · 200 animais (120 + 80) · consomem ~62,8 kg/dia"
 * Sem ritmo > 0: sem o trecho " · consomem …". 1 animal → "1 animal". Sem pastos: só o ritmo (ou '').
 * @param {{ pastos?: Array<{ nome?: unknown, cabecas?: unknown }>, ritmoKgDia?: unknown }} p
 * @returns {string}
 */
export function linhaDoCocho(p) {
  const { pastos, ritmoKgDia } = p ?? {};
  const lista = (Array.isArray(pastos) ? pastos : []).filter(Boolean);
  const cabecas = lista.map((x) => Math.max(0, Math.round(num(x.cabecas) ?? 0)));
  /** @type {string[]} */
  const partes = [];
  if (lista.length > 0) {
    partes.push(lista.map((x) => texto(x.nome)).filter(Boolean).join(' + ') || '—');
    const total = cabecas.reduce((s, c) => s + c, 0);
    const animais = plural(total, 'animal', 'animais');
    partes.push(lista.length > 1 ? `${animais} (${cabecas.join(' + ')})` : animais);
  }
  const ritmo = num(ritmoKgDia);
  if (ritmo !== null && ritmo > 0) partes.push(`consomem ~${umaCasa(ritmo)} kg/dia`);
  return partes.join(' · ');
}

/**
 * Situação da data do abastecimento (texto 'AAAA-MM-DD'; sem relógio). Ordem:
 * 'invalida' (data ou hoje inválidos) → 'futura' (data > hoje) →
 * 'antes_do_ultimo' (data < último abastecimento) → 'hoje' → 'atrasado'
 * (data < hoje). A mesma data do último abastecimento é aceita (fatia 1).
 * @param {{ data: unknown, hoje: unknown, ultimaData?: unknown }} p
 * @returns {SituacaoDaData}
 */
export function situacaoDaData(p) {
  const { data, hoje, ultimaData = null } = p ?? {};
  if (!ehDiaValido(data) || !ehDiaValido(hoje)) return 'invalida';
  const d = String(data);
  const h = String(hoje);
  if (d > h) return 'futura';
  if (ehDiaValido(ultimaData) && d < String(ultimaData)) return 'antes_do_ultimo';
  return d === h ? 'hoje' : 'atrasado';
}

/**
 * "Lançamento atrasado (DD/MM/AAAA): sem sugestão."
 * @param {unknown} data 'AAAA-MM-DD'
 * @returns {string}
 */
export function avisoAtrasado(data) {
  return t("livestock.lancamentoAtrasadoSemSugestao", "Lançamento atrasado ({{data}}): sem sugestão.", { data: diaMesAno(data) });
}

/**
 * Texto de origem da sugestão: "pelo histórico dos grupos" | "esperado da
 * formulação", + " · faltou sal: +10%" quando a margem > 0. Recebe o resultado
 * de `sugestaoDeQuantidade`; sem sugestão (motivo ≠ null) → ''.
 * @param {{ motivo?: unknown, origem?: unknown, margem?: unknown }|null|undefined} sugestao
 * @returns {string}
 */
export function textoOrigemDaSugestao(sugestao) {
  if (!sugestao || sugestao.motivo !== null) return '';
  const origem =
    sugestao.origem === 'historico_dos_grupos' ? ORIGEM_SUGESTAO.historico_dos_grupos : ORIGEM_SUGESTAO.esperado_da_formulacao;
  const margem = num(sugestao.margem) ?? 0;
  return margem > 0 ? t("livestock.faltouSal", "{{origem}} · faltou sal: +{{margem}}%", { origem, margem: Math.round(margem * 100) }) : origem;
}

/**
 * Resumo da quantidade digitada no passo 2 (tudo pela DATA informada):
 *  - texto: "Com <quantidadeTexto> dá para N dias · volte até DD/MM" (`daPara`/`volteAte` da fatia 2);
 *  - só com data < hoje: restamHojeKg = máx(0, fica + quantidade − ritmo × dias desde a data)
 *    (4 casas) e textoRestam "hoje restam ~X kg" (1 casa);
 *  - volte até < hoje: jaPassou e textoPassou "deveria ter voltado em DD/MM (há N dias)".
 * Sem ritmo > 0, sem quantidade > 0 ou data inválida → null. Sem `quantidadeTexto`, usa "<kg> kg".
 * @param {{
 *   data: unknown, hoje?: unknown, ritmoKgDia: unknown, ficaKg?: unknown, quantidadeKg: unknown,
 *   margem?: unknown, quantidadeTexto?: string|null
 * }} p
 * @returns {null | {
 *   daParaDias: number, volteAte: string, texto: string,
 *   restamHojeKg: number|null, textoRestam: string|null,
 *   jaPassou: boolean, textoPassou: string|null
 * }}
 */
export function resumoDaQuantidade(p) {
  const { data, hoje = null, ritmoKgDia, ficaKg = 0, quantidadeKg, margem = 0, quantidadeTexto = null } = p ?? {};
  const ritmo = num(ritmoKgDia);
  const qtd = num(quantidadeKg);
  if (ritmo === null || !(ritmo > 0) || qtd === null || !(qtd > 0) || !ehDiaValido(data)) return null;
  const dia = String(data);
  const fica = Math.max(0, num(ficaKg) ?? 0);
  const dias = /** @type {number} */ (daPara({ ritmoKgDia: ritmo, ficaKg: fica, quantidadeKg: qtd, margem }));
  const volta = volteAte(dia, dias);
  const qtdTexto = texto(quantidadeTexto) || `${kgTexto(qtd)} kg`;
  const resumoTexto = t("livestock.comDaParaVolteAte", "Com {{qtdTexto}} dá para {{dias}} · volte até {{volta}}", { qtdTexto, dias: plural(dias, 'dia', 'dias'), volta: diaMes(volta) });

  const temHoje = ehDiaValido(hoje);
  const h = String(hoje);
  let restamHojeKg = null;
  let textoRestam = null;
  if (temHoje && dia < h) {
    const desde = /** @type {number} */ (diasEntre(dia, h));
    restamHojeKg = arred(Math.max(0, fica + qtd - ritmo * desde), 4);
    textoRestam = `hoje restam ~${umaCasa(restamHojeKg)} kg`;
  }
  const jaPassou = temHoje && volta < h;
  const textoPassou = jaPassou
    ? t("livestock.deveriaTerVoltadoEmHa", "deveria ter voltado em {{volta}} (há {{volta2}})", { volta: diaMes(volta), volta2: plural(/** @type {number} */ (diasEntre(volta, h)), 'dia', 'dias') })
    : null;

  return { daParaDias: dias, volteAte: volta, texto: resumoTexto, restamHojeKg, textoRestam, jaPassou, textoPassou };
}
