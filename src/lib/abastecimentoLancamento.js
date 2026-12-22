/**
 * D-PROD-760 — regras PURAS do lançamento único do abastecimento, o mesmo no menu Abastecimentos e no mapa.
 *
 * Uma escolha puxa a outra: a máquina traz a atividade aberta dela (quando é uma só); a atividade traz o setor, a área e
 * quem está com a máquina; o combustível traz o depósito (quando é um só). O setor vem antes da área, os dois sem ser
 * obrigatórios. O servidor confere tudo de novo e acha o tanque sozinho.
 *
 * Sem React e sem rede. Quantidade e leitura são o TEXTO digitado; `corpoDoLancamento` manda o canônico ("80.5").
 */
import { comparar, ehCanonico, ehPositivo, lerNumeroLocal, paraTextoDeEdicao } from './dinheiroDecimal.js';
import { ehDiaValido } from './diaCivil.js';
import { corpoDaEscolha, pendenciaDoLote } from './estoqueLotesRegras.js';
import { LIMITES_ABASTECIMENTO, LOCALE_ABASTECIMENTO, UNIDADE_MEDIDOR, canonicoDoDigitado, formatarDiaAbastecimento, formatarLeitura, medidorExigeLeitura } from './abastecimentoRegras.js';
import { t } from './i18n/estado.js';

/** O tamanho da observação no servidor. */
export const LIMITE_OBSERVACAO = 2000;

/** @typedef {{ maquinas: any[], responsaveis: any[], atividades: any[], setores: any[], areas: any[], combustiveis: any[] }} OpcoesDoLancamento */
export const SEM_OPCOES = /** @type {OpcoesDoLancamento} */ (Object.freeze({ maquinas: [], responsaveis: [], atividades: [], setores: [], areas: [], combustiveis: [] }));

/** @param {any[]} lista @param {unknown} id @param {string} [campo] */
const achar = (lista, id, campo = 'id') => (id ? (lista.find((x) => String(x[campo]) === String(id)) ?? null) : null);
const texto = (/** @type {unknown} */ v) => (typeof v === 'string' ? v.trim() : '');

export const maquinaDo = (/** @type {any} */ form, /** @type {OpcoesDoLancamento} */ o) => achar(o.maquinas, form.bem_id);
export const atividadeDo = (/** @type {any} */ form, /** @type {OpcoesDoLancamento} */ o) => achar(o.atividades, form.maquina_servico_id, 'maquina_servico_id');
export const combustivelDo = (/** @type {any} */ form, /** @type {OpcoesDoLancamento} */ o) => achar(o.combustiveis, form.produto_id);
export const medidorDo = (/** @type {any} */ form, /** @type {OpcoesDoLancamento} */ o) => String(maquinaDo(form, o)?.medidor?.tipo ?? 'SEM_MEDIDOR');
/** As atividades abertas da máquina escolhida. */
export const atividadesDaMaquina = (/** @type {any} */ form, /** @type {OpcoesDoLancamento} */ o) => (form.bem_id ? o.atividades.filter((a) => String(a.bem_id) === String(form.bem_id)) : []);
/** As áreas do setor escolhido (sem setor, nenhuma: ele vem antes). */
export const areasDoSetor = (/** @type {any} */ form, /** @type {OpcoesDoLancamento} */ o) => (form.setor_id ? o.areas.filter((a) => String(a.setor_id) === String(form.setor_id)) : []);
/** O setor e a área são os da atividade: ficam travados. */
export const lugarDaAtividade = (/** @type {any} */ form, /** @type {OpcoesDoLancamento} */ o) => Boolean(atividadeDo(form, o)?.area_id);

/** @param {string} hoje AAAA-MM-DD no fuso da fazenda */
export const lancamentoVazio = (hoje) => ({
  data_operacional: hoje,
  responsavel_id: '',
  /** O responsável veio sozinho (da atividade ou por ser o único): outra atividade pode trocar. */
  responsavel_sugerido: true,
  bem_id: '',
  maquina_servico_id: '',
  setor_id: '',
  area_id: '',
  medidor_leitura: '',
  produto_id: '',
  local_estoque_id: '',
  quantidade: '',
  tanque_cheio: false,
  observacao: '',
  lotes: /** @type {any} */ (null),
});

/** @param {any} form @param {OpcoesDoLancamento} o @param {string} id */
export const escolherSetor = (form, o, id) => {
  const area = achar(o.areas, form.area_id);
  return { ...form, setor_id: id, area_id: area && String(area.setor_id) === String(id) ? form.area_id : '' };
};

/** @param {any} form @param {OpcoesDoLancamento} o @param {string} id a máquina do serviço, ou '' para nenhuma */
export const escolherAtividade = (form, o, id) => {
  const antes = atividadeDo(form, o);
  const a = achar(o.atividades, id, 'maquina_servico_id');
  const novo = { ...form, maquina_servico_id: a ? String(a.maquina_servico_id) : '' };
  if (a?.area_id) Object.assign(novo, { setor_id: String(a.setor_id ?? ''), area_id: String(a.area_id) });
  // O setor e a área que tinham vindo da outra atividade saem com ela.
  else if (antes?.area_id) Object.assign(novo, { setor_id: '', area_id: '' });
  if (a && form.responsavel_sugerido && achar(o.responsaveis, a.operador_id)) novo.responsavel_id = String(a.operador_id);
  return completar(novo, o);
};

/** @param {any} form @param {OpcoesDoLancamento} o @param {string} id */
export const escolherMaquina = (form, o, id) => {
  if (String(form.bem_id) === String(id)) return form;
  const novo = { ...form, bem_id: id, medidor_leitura: '' };
  const abertas = atividadesDaMaquina(novo, o);
  return escolherAtividade(novo, o, abertas.length === 1 ? String(abertas[0].maquina_servico_id) : '');
};

/** @param {any} form @param {OpcoesDoLancamento} o @param {string} id */
export const escolherCombustivel = (form, o, id) => {
  const depositos = achar(o.combustiveis, id)?.depositos ?? [];
  const fica = depositos.some((/** @type {any} */ d) => String(d.id) === String(form.local_estoque_id));
  return { ...form, produto_id: id, local_estoque_id: fica ? form.local_estoque_id : depositos.length === 1 ? String(depositos[0].id) : '', lotes: null };
};

/** O que só tem uma opção já vem escolhido (só preenche o que está vazio). @param {any} form @param {OpcoesDoLancamento} o */
export const completar = (form, o) => {
  let f = form;
  if (!f.responsavel_id && o.responsaveis.length === 1) f = { ...f, responsavel_id: String(o.responsaveis[0].id) };
  if (!f.setor_id && !f.area_id && o.setores.length === 1) f = { ...f, setor_id: String(o.setores[0].id) };
  if (!f.produto_id && o.combustiveis.length === 1) f = escolherCombustivel(f, o, String(o.combustiveis[0].id));
  return f;
};

/** O formulário novo; no mapa, com a máquina e a atividade já escolhidas. @param {string} hoje @param {OpcoesDoLancamento} o @param {string|null} [maquinaServicoId] */
export const lancamentoNovo = (hoje, o, maquinaServicoId = null) => {
  const a = achar(o.atividades, maquinaServicoId, 'maquina_servico_id');
  const f = lancamentoVazio(hoje);
  return a ? escolherAtividade({ ...f, bem_id: String(a.bem_id) }, o, String(a.maquina_servico_id)) : completar(f, o);
};

/** Número canônico como a pessoa digitaria ("80.5000" → "80,5"). @param {unknown} v */
const digitavel = (v) => (ehCanonico(v) ? paraTextoDeEdicao(/** @type {string} */ (v), LOCALE_ABASTECIMENTO, { casasMin: 0, casasMax: 4 }) : '');

/** O registro gravado no formulário, para corrigir. @param {any} d o detalhe */
export const lancamentoDoRegistro = (d) => ({
  data_operacional: String(d.data_operacional ?? '').slice(0, 10),
  responsavel_id: String(d.responsavel?.id ?? ''),
  responsavel_sugerido: false,
  bem_id: String(d.bem?.id ?? ''),
  maquina_servico_id: String(d.atividade?.maquina_servico_id ?? ''),
  setor_id: String(d.setor?.id ?? ''),
  area_id: String(d.area?.id ?? ''),
  medidor_leitura: digitavel(d.medidor?.leitura),
  produto_id: String(d.produto?.id ?? ''),
  local_estoque_id: String(d.local_estoque?.id ?? ''),
  quantidade: digitavel(d.quantidade),
  tanque_cheio: d.tanque_cheio === true,
  observacao: String(d.observacao ?? ''),
  lotes: null,
});

/**
 * As opções com o que o registro já usa e que saiu das listas (inativado, atividade concluída): sem isso, corrigir a
 * quantidade apagaria o resto. @param {OpcoesDoLancamento} o @param {any} d @returns {OpcoesDoLancamento}
 */
export const opcoesComORegistro = (o, d) => {
  if (!d) return o;
  const mais = (/** @type {any[]} */ lista, /** @type {any} */ item, campo = 'id') => (item?.[campo] && !achar(lista, item[campo], campo) ? [...lista, item] : lista);
  const local = d.local_estoque?.id ? { id: d.local_estoque.id, nome: d.local_estoque.nome } : null;
  const combustiveis = mais(o.combustiveis, d.produto?.id ? { id: d.produto.id, nome: d.produto.nome, unidade: d.unidade, controla_lote: false, depositos: [] } : null)
    .map((c) => (local && String(c.id) === String(d.produto?.id) ? { ...c, depositos: mais(c.depositos ?? [], local) } : c));
  return {
    maquinas: mais(o.maquinas, d.bem ? { ...d.bem, medidor: { tipo: d.medidor?.tipo ?? null, unidade: d.medidor?.unidade ?? null } } : null),
    responsaveis: mais(o.responsaveis, d.responsavel),
    atividades: mais(o.atividades, d.atividade ? { ...d.atividade, bem_id: d.bem?.id, setor_id: d.setor?.id ?? null, area_id: d.atividade.area_id ?? d.area?.id ?? null } : null, 'maquina_servico_id'),
    setores: mais(o.setores, d.setor),
    areas: mais(o.areas, d.area ? { ...d.area, setor_id: d.setor?.id } : null),
    combustiveis,
  };
};

const doNumero = (/** @type {string} */ motivo) =>
  motivo === 'casas' ? t("machinery.noMaximo4CasasDecimais", "No máximo 4 casas decimais.") : motivo === 'limite' ? t("machinery.numeroGrandeDemais", "Número grande demais.") : t("machinery.numeroInvalidoUseVirgulaParaDecimaisEx", "Número inválido (use vírgula para decimais, ex.: 80,5).");

/**
 * A leitura menor que a última, quando a última é de um dia ANTES: no mesmo dia, a ordem dos lançamentos não importa.
 * @param {any} form @param {{ leitura?: string|null, data?: string|null }|null} ultima @param {string} unidade
 */
export const erroDaLeitura = (form, ultima, unidade) => {
  const lida = canonicoDoDigitado(form.medidor_leitura, LIMITES_ABASTECIMENTO.LEITURA);
  if (!lida || !ultima || !ehCanonico(ultima.leitura) || !ultima.data || !(texto(form.data_operacional) > ultima.data)) return null;
  if (comparar(lida, /** @type {string} */ (ultima.leitura)) >= 0) return null;
  return t("machinery.menorQueAUltimaLeituraEm", "Menor que a última leitura ({{referencia}}{{sufixo}} em {{diaReferencia}}).", { referencia: formatarLeitura(ultima.leitura), sufixo: unidade ? ` ${unidade}` : '', diaReferencia: formatarDiaAbastecimento(ultima.data) });
};

/**
 * @param {any} form @param {OpcoesDoLancamento} o @param {{ hoje: string, ultima?: any }} ctx
 * @returns {{ erros: Record<string, string>, semLeitura: boolean }} `semLeitura`: tem medidor e a leitura ficou vazia (a
 *   tela pergunta se ele está quebrado)
 */
export const validarLancamento = (form, o, { hoje, ultima = null }) => {
  /** @type {Record<string, string>} */
  const erros = {};
  const dia = texto(form.data_operacional);
  if (!ehDiaValido(dia)) erros.data_operacional = t("machinery.informeADataDoAbastecimento", "Informe a data do abastecimento.");
  else if (hoje && dia > hoje) erros.data_operacional = t("machinery.aDataNaoPodeSerPosteriorA", "A data não pode ser posterior a hoje na fazenda.");
  if (!form.responsavel_id && o.responsaveis.length) erros.responsavel_id = t("machinery.escolhaQuemAbasteceu", "Escolha quem abasteceu.");
  if (!maquinaDo(form, o)) erros.bem_id = t("machinery.escolhaAMaquinaOuVeiculo", "Escolha a máquina ou veículo.");
  const produto = combustivelDo(form, o);
  if (!produto) erros.produto_id = t("machinery.escolhaOCombustivel", "Escolha o combustível.");
  else if (!achar(produto.depositos ?? [], form.local_estoque_id)) erros.local_estoque_id = t("machinery.escolhaDeOndeSaiu", "Escolha de onde saiu.");
  const quantidade = lerNumeroLocal(form.quantidade, LOCALE_ABASTECIMENTO, LIMITES_ABASTECIMENTO.QUANTIDADE);
  if (!quantidade.ok) erros.quantidade = quantidade.motivo === 'vazio' ? t("machinery.informeAQuantidadeAbastecida", "Informe a quantidade abastecida.") : doNumero(String(quantidade.motivo));
  else if (!ehPositivo(/** @type {string} */ (quantidade.valor))) erros.quantidade = t("machinery.informeUmaQuantidadeMaiorQueZero", "Informe uma quantidade maior que zero.");
  let semLeitura = false;
  const tipo = medidorDo(form, o);
  if (medidorExigeLeitura(tipo)) {
    const leitura = lerNumeroLocal(form.medidor_leitura, LOCALE_ABASTECIMENTO, LIMITES_ABASTECIMENTO.LEITURA);
    if (leitura.ok) {
      const abaixo = erroDaLeitura(form, ultima, UNIDADE_MEDIDOR[tipo] ?? '');
      if (abaixo) erros.medidor_leitura = abaixo;
    } else if (leitura.motivo === 'vazio') semLeitura = true;
    else erros.medidor_leitura = doNumero(String(leitura.motivo));
  }
  if (texto(form.observacao).length > LIMITE_OBSERVACAO) erros.observacao = t("machinery.textoLongoDemais", "Texto longo demais.");
  if (!erros.quantidade) {
    const pendencia = pendenciaDoLote({ produto, erroLote: form.erroLote, loteVencido: form.loteVencido, confirmaVencido: form.confirmaVencido });
    if (pendencia) erros.lotes = pendencia;
  }
  return { erros, semLeitura };
};

/**
 * O corpo do lançamento (sem `tanque_id`: o servidor acha o tanque).
 * @param {string} empresaId @param {any} form @param {OpcoesDoLancamento} o @param {{ sem_leitura?: boolean, confirmar_salto?: boolean, confirmar_repetido?: boolean }} [confirmacoes]
 */
export const corpoDoLancamento = (empresaId, form, o, confirmacoes = {}) => {
  const lotes = combustivelDo(form, o)?.controla_lote ? corpoDaEscolha(form.lotes) : null;
  return {
    empresa_id: empresaId,
    bem_id: form.bem_id,
    produto_id: form.produto_id,
    local_estoque_id: form.local_estoque_id,
    data_operacional: texto(form.data_operacional),
    quantidade: canonicoDoDigitado(form.quantidade, LIMITES_ABASTECIMENTO.QUANTIDADE),
    medidor_leitura: medidorExigeLeitura(medidorDo(form, o)) ? canonicoDoDigitado(form.medidor_leitura, LIMITES_ABASTECIMENTO.LEITURA) : null,
    tanque_cheio: form.tanque_cheio === true,
    observacao: texto(form.observacao) || null,
    maquina_servico_id: form.maquina_servico_id || null,
    responsavel_id: form.responsavel_id || null,
    setor_id: form.setor_id || null,
    area_id: form.area_id || null,
    ...(lotes?.length ? { lotes } : {}),
    ...Object.fromEntries(Object.entries(confirmacoes).filter(([, v]) => v === true)),
  };
};

const CONFIRMACOES = ['sem_leitura', 'confirmar_salto', 'confirmar_repetido'];

/** Só o que mudou; `null` quando nada mudou. @param {Record<string, any>} corpo @param {Record<string, any>} antes o corpo do registro como estava */
export const mudancasDaCorrecao = (corpo, antes) => {
  const mudou = Object.fromEntries(Object.entries(corpo).filter(([k, v]) => k !== 'empresa_id' && !CONFIRMACOES.includes(k) && (k === 'lotes' || v !== (antes[k] ?? null))));
  if (!Object.keys(mudou).length) return null;
  return { ...mudou, ...Object.fromEntries(CONFIRMACOES.filter((k) => corpo[k]).map((k) => [k, true])) };
};

/** O campo da tela a que a recusa do servidor pertence. */
export const CAMPO_DO_SERVIDOR = Object.freeze(/** @type {Record<string, string>} */ ({
  bem_id: 'bem_id', produto_id: 'produto_id', local_estoque_id: 'local_estoque_id', data_operacional: 'data_operacional', quantidade: 'quantidade', medidor_leitura: 'medidor_leitura',
  responsavel_id: 'responsavel_id', maquina_servico_id: 'maquina_servico_id', setor_id: 'setor_id', area_id: 'area_id', lotes: 'lotes', observacao: 'observacao',
}));

/** A pergunta que a recusa pede antes de gravar, ou null. @param {{ code?: string|null, reason?: string|null }} erro @returns {'confirmar_salto'|'confirmar_repetido'|null} */
export const confirmacaoPedida = ({ code, reason }) => (code === 'ABASTECIMENTO_REPETIDO' ? 'confirmar_repetido' : code === 'MEDIDOR_LEITURA_INVALIDA' && reason === 'salto_grande' ? 'confirmar_salto' : null);
