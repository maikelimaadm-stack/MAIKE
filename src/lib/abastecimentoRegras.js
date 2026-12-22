/**
 * Regras PURAS da tela Abastecimentos (Patrimônio P1-02, D-PROD-159; revistas
 * pela D-PROD-162, SIMPLIFICA-01).
 *
 * Sem React, sem rede, sem `@/`: só imports relativos com `.js` — o teste de
 * integração do backend (INT-1) importa este módulo no Node e manda à API REAL
 * os corpos que ele monta. Quantidades viajam como TEXTO canônico ("80.5"):
 * nada de `Number`/`parseFloat` em quantidade, leitura ou custo.
 *
 * D-PROD-162: o abastecimento baixa do estoque EXATAMENTE a quantidade
 * digitada, na unidade de estoque do Produto. Não existe fator kg/L nem tipo
 * de combustível: o Produto vem dos "Produtos aceitos" do tanque (opção do
 * servidor) e a tela só mostra a unidade dele. A capacidade do tanque é em
 * litros e só é conferida para Produto em `L`.
 *
 * D-PROD-169: o Produto pode estar em QUALQUER unidade de estoque (`L`, `KG`
 * ou `SACO`). A quantidade é digitada na unidade EFETIVA do estoque: litros
 * para `L`; quilos para `KG` e para `SACO` (o SACO guarda o estoque em kg). O
 * abastecimento gravado continua com `unidade` `L` ou `KG` (SACO grava `KG`).
 *
 * O formulário guarda o texto DIGITADO no formato do Brasil ("80,5"); os
 * `montarCorpo*` convertem para o canônico com `lerNumeroLocal` (nunca
 * arredondam: casa a mais é recusada).
 */
import { comparar, ehCanonico, ehPositivo, formatarMoeda, formatarNumero, lerNumeroLocal, somar } from './dinheiroDecimal.js';
import { ehDiaValido, formatarDia } from './diaCivil.js';
import { corpoDaEscolha, pendenciaDoLote } from './estoqueLotesRegras.js';
import { t } from './i18n/estado.js';

export const LOCALE_ABASTECIMENTO = undefined; // D-PROD-711: sem formato fixo, vale o da empresa aberta

export const LIMITES_ABASTECIMENTO = Object.freeze({
  QUANTIDADE: Object.freeze({ inteiros: 10, casas: 4 }),
  LEITURA: Object.freeze({ inteiros: 10, casas: 4 }),
});

/**
 * D-PROD-211: valor total da nota do posto externo, em reais com até 2 casas
 * (o teto do estoque). Fica fora de `LIMITES_ABASTECIMENTO` (o contrato dela é
 * congelado pelos testes da D-PROD-162).
 */
export const LIMITES_CUSTO_EXTERNO = Object.freeze({ inteiros: 10, casas: 2 });

/**
 * D-PROD-211: de onde sai o combustível. `ESTOQUE` (padrão) baixa do estoque da
 * fazenda pelo motor FIFO; `EXTERNO` é o posto de estrada: sem local, sem baixa,
 * com o valor total da nota.
 */
export const ORIGEM_ESTOQUE = 'ESTOQUE';
export const ORIGEM_EXTERNO = 'EXTERNO';
export const ORIGENS_ABASTECIMENTO = Object.freeze([ORIGEM_ESTOQUE, ORIGEM_EXTERNO]);
export const ROTULO_ORIGEM_ABASTECIMENTO = Object.freeze(/** @type {Record<string, string>} */ ({ get ESTOQUE() { return t("machinery.estoqueDaFazenda", "Estoque da fazenda"); }, get EXTERNO() { return t("machinery.postoExterno2", "Posto externo"); } }));
/** A origem do formulário ou do registro (ausente = `ESTOQUE`). @param {unknown} v */
export const origemDe = (v) => (v && typeof v === 'object' && /** @type {any} */ (v).origem === ORIGEM_EXTERNO ? ORIGEM_EXTERNO : ORIGEM_ESTOQUE);
/** O formulário ou o registro é de posto externo? @param {unknown} v */
export const ehExterno = (v) => origemDe(v) === ORIGEM_EXTERNO;
/** "Estoque da fazenda" / "Posto externo". @param {unknown} v */
export const rotuloDaOrigem = (v) => ROTULO_ORIGEM_ABASTECIMENTO[origemDe(v)];

/** Teto do motor de estoque (quantidade e valor). */
export const LIMITE_ESTOQUE = '9999999999.9999';

export const PADRAO_OPERATION_ID = /^[A-Za-z0-9_.:-]{8,128}$/;
export const MEDIDORES_CONTADOR = Object.freeze(['HORIMETRO', 'ODOMETRO', 'CICLOS']);
export const STATUS_ABASTECIMENTO = Object.freeze(['CONFIRMADO', 'CANCELADO']);

/**
 * Unidade GRAVADA no abastecimento (`AbastecimentoBem.unidade`, a unidade
 * efetiva do estoque; `UNIDADES_ABASTECIMENTO` no servidor): `L` ou `KG`.
 */
export const UNIDADES_ABASTECIMENTO = Object.freeze(['L', 'KG']);
/**
 * Unidades de estoque do PRODUTO que o abastecimento aceita (D-PROD-169):
 * litros, quilos e sacos.
 */
export const UNIDADES_PRODUTO_ABASTECIMENTO = Object.freeze(['L', 'KG', 'SACO']);
/** Rótulo curto da unidade (`L` / `kg`), o mesmo do servidor (`rotuloDaUnidade`). */
export const ROTULO_UNIDADE_ABASTECIMENTO = Object.freeze(/** @type {Record<string, string>} */ ({ L: 'L', KG: 'kg' }));

/**
 * Dica fixa do Produto controlado em quilos (achado D8 da D-PROD-162): o
 * frentista lê litros na bomba, mas a baixa é em kg. Aparece sob o campo
 * Quantidade e de novo na Revisão.
 */
export const DICA_PRODUTO_EM_KG = 'Este Produto é controlado em quilos: digite kg, não os litros da bomba.';
/** D-PROD-169: o Produto em sacos guarda o estoque em quilos — digita-se kg, não sacos. */
export const DICA_PRODUTO_EM_SACO = 'Este Produto é em sacos, com estoque em quilos: digite kg (não sacos nem os litros da bomba).';

/** @param {unknown} u @returns {u is 'L'|'KG'} */
export const ehUnidadeDeAbastecimento = (u) => typeof u === 'string' && UNIDADES_ABASTECIMENTO.includes(u);
/**
 * Unidade em que a quantidade é digitada e baixada (a unidade EFETIVA do
 * estoque): `L` → `L`; `KG` e `SACO` → `KG`; outra → null.
 * @param {unknown} u @returns {'L'|'KG'|null}
 */
export const unidadeDoAbastecimentoDoProduto = (u) =>
  typeof u === 'string' && UNIDADES_PRODUTO_ABASTECIMENTO.includes(u) ? (u === 'L' ? 'L' : 'KG') : null;
/** "L" / "kg" (SACO → "kg"; '' quando a unidade não é de abastecimento). @param {unknown} u */
export const rotuloDaUnidade = (u) => {
  const efetiva = unidadeDoAbastecimentoDoProduto(u);
  return efetiva ? ROTULO_UNIDADE_ABASTECIMENTO[efetiva] : '';
};
/**
 * Dica sob a quantidade (e na Revisão) pela unidade de estoque do PRODUTO:
 * KG → kg, não litros; SACO → kg, não sacos; L (ou desconhecida) → nenhuma.
 * @param {unknown} u @returns {string|null}
 */
export const dicaDaUnidadeDoProduto = (u) => (u === 'KG' ? t("machinery.esteProdutoEControladoEmQuilosDigite", "Este Produto é controlado em quilos: digite kg, não os litros da bomba.") : u === 'SACO' ? t("machinery.esteProdutoEEmSacosComEstoque", "Este Produto é em sacos, com estoque em quilos: digite kg (não sacos nem os litros da bomba).") : null);

/** @param {unknown} tipo */
export const medidorExigeLeitura = (tipo) => typeof tipo === 'string' && MEDIDORES_CONTADOR.includes(tipo);

/** @param {unknown} v */
const texto = (v) => (typeof v === 'string' ? v.trim() : '');
/** @param {unknown} v */
const textoOuNulo = (v) => (texto(v) ? texto(v) : null);
/** @param {unknown} v */
const idDe = (v) => (v && typeof v === 'object' && typeof (/** @type {any} */ (v).id) === 'string' ? /** @type {any} */ (v).id : typeof v === 'string' && v ? v : null);

/**
 * Lê o texto digitado (pt-BR) como canônico, ou null quando vazio/ inválido.
 * @param {unknown} digitado @param {{ inteiros: number, casas: number }} limites
 */
export const canonicoDoDigitado = (digitado, limites) => {
  const r = lerNumeroLocal(digitado, LOCALE_ABASTECIMENTO, limites);
  return r.ok ? /** @type {string} */ (r.valor) : null;
};

/** Bloqueios de quantidade em que o número do plano não é uma baixa: zero ou acima do teto das colunas do estoque. */
const MOTIVOS_SEM_BAIXA = new Set(['quantidade_nao_positiva', 'valor_excede_limite_estoque']);

/**
 * Quantidade que a revisão mostra como baixa do estoque: a do plano (na
 * unidade do Produto), ou null quando o servidor bloqueou a quantidade ou o
 * Produto não está em L, KG nem SACO (aí "baixa de 0 L" ao lado do bloqueio
 * só confunde: nada seria baixado). A unidade é `plano.unidade`.
 * @param {{ plano?: any, bloqueios?: any[] } | null | undefined} previa
 * @returns {string|null}
 */
export const quantidadeDaBaixaNaPrevia = (previa) => {
  const quantidade = previa?.plano?.quantidade;
  if (!ehCanonico(quantidade) || !ehPositivo(quantidade) || !unidadeDoAbastecimentoDoProduto(previa?.plano?.unidade)) return null;
  const bloqueios = Array.isArray(previa?.bloqueios) ? previa.bloqueios : [];
  const semBaixa = bloqueios.some((/** @type {any} */ b) => b?.code === 'OPERACAO_VALORES_INVALIDOS' && MOTIVOS_SEM_BAIXA.has(String(b?.reason ?? '')));
  return semBaixa ? null : /** @type {string} */ (quantidade);
};

/**
 * Formulário em branco. `bem` e `produto` são as OPÇÕES escolhidas (objetos do
 * servidor); os demais, ids ou texto digitado. `quantidade` é o texto digitado
 * na unidade do Produto.
 * @param {string} hoje AAAA-MM-DD no fuso da fazenda
 */
export const formularioVazio = (hoje) => ({
  bem: null,
  tanque_id: null,
  produto: null,
  // D-PROD-211: origem (ESTOQUE | EXTERNO) e, no posto externo, o valor total da nota (texto digitado).
  origem: ORIGEM_ESTOQUE,
  local_estoque_id: null,
  data_operacional: hoje,
  quantidade: '',
  custo_total: '',
  medidor_leitura: '',
  tanque_cheio: false,
  observacao: '',
  referencia_externa: '',
});

// ─── Opção de PRODUTO do bem → formulário (A16) ──────────────────────────

/**
 * Aplica ao formulário a opção de PRODUTO escolhida (`produtos-do-bem`, A16):
 * os tanques que aceitam o Produto vêm da opção do SERVIDOR (os "Produtos
 * aceitos" de cada tanque), nunca de mapa na tela nem do nome.
 * Tanque: o único, ou o já escolhido se o Produto é o mesmo e o tanque segue
 * aceito; senão a tela pergunta. Local: só sobrevive se o Produto não mudou.
 * @param {any} form @param {any} item
 */
export const opcaoNoFormulario = (form, item) => ({
  ...form,
  produto: { ...item.produto, tanques: item.tanques, pronto: item.pronto === true },
  tanque_id:
    item.tanques.length === 1
      ? String(item.tanques[0].id)
      : item.tanques.some((/** @type {any} */ t) => String(t.id) === String(form.tanque_id)) && String(form.produto?.id) === String(item.produto.id)
        ? form.tanque_id
        : null,
  local_estoque_id: String(form.produto?.id) === String(item.produto.id) ? form.local_estoque_id : null,
});

/**
 * O Produto que a tela escolhe SOZINHA: só quando a resposta é do bem atual,
 * COMPLETA (`has_more === false`) e com exatamente UMA opção. Página parcial,
 * resposta atrasada de outro bem ou várias opções → null (o operador escolhe).
 * @param {any} resposta @param {string|null} bemId
 */
export const produtoAutomatico = (resposta, bemId) => {
  if (!resposta || typeof resposta !== 'object' || !bemId) return null;
  if (String(resposta.bem?.id ?? '') !== String(bemId)) return null;
  if (resposta.has_more !== false) return null;
  const itens = Array.isArray(resposta.itens) ? resposta.itens : [];
  return itens.length === 1 ? itens[0] : null;
};

/**
 * A escolha do formulário ainda está entre as opções do servidor? `ausente` só
 * com resposta COMPLETA do mesmo bem sem o Produto do formulário; página
 * parcial ou resposta de outro bem → `indeterminado` (nada a concluir).
 * @param {any} resposta @param {any} form
 * @returns {'presente'|'ausente'|'indeterminado'}
 */
export const situacaoDaEscolha = (resposta, form) => {
  const produtoId = idDe(form?.produto);
  const bemId = idDe(form?.bem);
  if (!produtoId || !bemId || !resposta || typeof resposta !== 'object') return 'indeterminado';
  if (String(resposta.bem?.id ?? '') !== bemId) return 'indeterminado';
  const itens = Array.isArray(resposta.itens) ? resposta.itens : [];
  if (itens.some((/** @type {any} */ i) => String(i?.produto?.id ?? '') === produtoId)) return 'presente';
  return resposta.has_more === false ? 'ausente' : 'indeterminado';
};

/** O tanque escolhido entre os que aceitam o Produto do formulário (ou null). @param {any} form */
export const tanqueDoFormulario = (form) => {
  const tanques = Array.isArray(form?.produto?.tanques) ? form.produto.tanques : [];
  const id = idDe(form?.tanque_id);
  return id ? (tanques.find((/** @type {any} */ t) => String(t?.id) === id) ?? null) : null;
};

/**
 * Unidade em que a quantidade do formulário é digitada (`L`/`KG`, a unidade
 * EFETIVA do estoque do Produto: SACO → `KG`), ou null.
 * @param {any} form @returns {'L'|'KG'|null}
 */
export const unidadeDoFormulario = (form) => unidadeDoAbastecimentoDoProduto(form?.produto?.unidade_principal_estoque);

/** Tipo do medidor do bem escolhido (opção `bens`: `medidor.tipo`). @param {any} form */
export const medidorDoFormulario = (form) => {
  const tipo = form?.bem?.medidor?.tipo;
  return typeof tipo === 'string' ? tipo : 'SEM_MEDIDOR';
};

/** @param {string} motivo */
const mensagemDoNumero = (motivo) =>
  motivo === 'casas' ? t("machinery.noMaximo4CasasDecimais", "No máximo 4 casas decimais.") : motivo === 'limite' ? t("machinery.numeroGrandeDemais", "Número grande demais.") : t("machinery.numeroInvalidoUseVirgulaParaDecimaisEx", "Número inválido (use vírgula para decimais, ex.: 80,5).");

/**
 * D-PROD-567: leitura digitada menor que a última leitura do medidor (a vigente que a tela mostra), num dia igual
 * ou posterior ao dela. O servidor recusaria na Revisão (leitura regressiva); a tela já avisa no campo. Sem
 * leitura vigente, dia anterior a ela ou leitura que não converte: null (o servidor continua decidindo).
 * @param {any} form @param {{ leitura?: unknown, data?: unknown } | null | undefined} vigente @param {string} [unidade] "h" ou "km"
 * @returns {string|null}
 */
export const erroDaLeituraAbaixoDaVigente = (form, vigente, unidade = '') => {
  const referencia = vigente && typeof vigente === 'object' ? String(vigente.leitura ?? '') : '';
  const diaReferencia = vigente && typeof vigente === 'object' ? String(vigente.data ?? '') : '';
  if (!ehCanonico(referencia) || !ehDiaValido(diaReferencia)) return null;
  const dia = texto(form?.data_operacional);
  if (!ehDiaValido(dia) || dia < diaReferencia) return null;
  const lida = lerNumeroLocal(form?.medidor_leitura, LOCALE_ABASTECIMENTO, LIMITES_ABASTECIMENTO.LEITURA);
  if (!lida.ok || comparar(/** @type {string} */ (lida.valor), referencia) >= 0) return null;
  const sufixo = unidade ? ` ${unidade}` : '';
  return t("machinery.menorQueAUltimaLeituraEm", "Menor que a última leitura ({{referencia}}{{sufixo}} em {{diaReferencia}}).", { referencia: formatarLeitura(referencia), sufixo, diaReferencia: formatarDiaAbastecimento(diaReferencia) });
};

/**
 * Validação LOCAL (o servidor confere tudo de novo, sob trava). Mensagens em
 * pt-BR. A capacidade (em litros) só é conferida quando a unidade é `L`; a
 * unidade vem de `ctx.unidade` ou do Produto do formulário (SACO conta como kg).
 * @param {any} form
 * @param {{ hoje?: string|null, capacidadeLitros?: string|null, unidade?: string|null,
 *   leituraVigente?: { leitura?: unknown, data?: unknown } | null, unidadeMedidor?: string }} [ctx]
 * @returns {{ erros: Record<string, string> }}
 */
export const validarFormulario = (form, ctx = {}) => {
  /** @type {Record<string, string>} */
  const erros = {};
  if (!idDe(form?.bem)) erros.bem = t("machinery.escolhaAMaquinaOuVeiculo", "Escolha a máquina ou veículo.");
  if (!idDe(form?.produto)) erros.produto = t("machinery.escolhaOProduto", "Escolha o Produto.");
  else {
    // Tanque e local dependem do Produto: só cobrados (e só visíveis) depois dele.
    if (!idDe(form?.tanque_id)) erros.tanque_id = t("machinery.escolhaQualTanqueSeraAbastecido", "Escolha qual tanque será abastecido.");
    // Posto externo (D-PROD-211): não há local; o combustível não sai do estoque.
    if (!ehExterno(form) && !idDe(form?.local_estoque_id)) erros.local_estoque_id = t("machinery.escolhaDeQualLocalDoEstoqueSai", "Escolha de qual local do estoque sai o Produto.");
  }
  if (ehExterno(form)) {
    const custo = lerNumeroLocal(form?.custo_total, LOCALE_ABASTECIMENTO, LIMITES_CUSTO_EXTERNO);
    if (!custo.ok) {
      erros.custo_total =
        custo.motivo === 'vazio'
          ? t("machinery.informeOValorTotalDaNotaDo", "Informe o valor total da nota do posto.")
          : custo.motivo === 'casas'
            ? t("machinery.noMaximo2CasasDecimaisCentavos", "No máximo 2 casas decimais (centavos).")
            : mensagemDoNumero(String(custo.motivo));
    } else if (!ehPositivo(/** @type {string} */ (custo.valor))) erros.custo_total = t("machinery.informeUmValorMaiorQueZero", "Informe um valor maior que zero.");
  }
  const dia = texto(form?.data_operacional);
  if (!ehDiaValido(dia)) erros.data_operacional = t("machinery.informeADataDoAbastecimento", "Informe a data do abastecimento.");
  else if (ctx.hoje && ehDiaValido(ctx.hoje) && dia > ctx.hoje) erros.data_operacional = t("machinery.aDataNaoPodeSerPosteriorA", "A data não pode ser posterior a hoje na fazenda.");
  const unidade = ctx.unidade === undefined ? unidadeDoFormulario(form) : unidadeDoAbastecimentoDoProduto(ctx.unidade);
  const quantidade = lerNumeroLocal(form?.quantidade, LOCALE_ABASTECIMENTO, LIMITES_ABASTECIMENTO.QUANTIDADE);
  if (!quantidade.ok) erros.quantidade = quantidade.motivo === 'vazio' ? t("machinery.informeAQuantidadeAbastecida", "Informe a quantidade abastecida.") : mensagemDoNumero(String(quantidade.motivo));
  else if (!ehPositivo(/** @type {string} */ (quantidade.valor))) erros.quantidade = t("machinery.informeUmaQuantidadeMaiorQueZero", "Informe uma quantidade maior que zero.");
  else if (unidade === 'L' && ehCanonico(ctx.capacidadeLitros) && comparar(/** @type {string} */ (quantidade.valor), /** @type {string} */ (ctx.capacidadeLitros)) > 0) {
    erros.quantidade = t("machinery.osLitrosPassamDaCapacidadeNominalDo", "Os litros passam da capacidade nominal do tanque.");
  }
  if (medidorExigeLeitura(medidorDoFormulario(form))) {
    const leitura = lerNumeroLocal(form?.medidor_leitura, LOCALE_ABASTECIMENTO, LIMITES_ABASTECIMENTO.LEITURA);
    if (!leitura.ok) erros.medidor_leitura = leitura.motivo === 'vazio' ? t("machinery.informeALeituraDoMedidor", "Informe a leitura do medidor.") : mensagemDoNumero(String(leitura.motivo));
    else if (ctx.leituraVigente) {
      const abaixo = erroDaLeituraAbaixoDaVigente(form, ctx.leituraVigente, ctx.unidadeMedidor);
      if (abaixo) erros.medidor_leitura = abaixo;
    }
  }
  if (texto(form?.observacao).length > 500) erros.observacao = t("machinery.noMaximo500Caracteres", "No máximo 500 caracteres.");
  if (texto(form?.referencia_externa).length > 64) erros.referencia_externa = t("machinery.noMaximo64Caracteres", "No máximo 64 caracteres.");
  // D-PROD-282 em todas as telas: combustível com lote, do estoque — a soma dos lotes e a confirmação do vencido.
  if (!ehExterno(form) && !erros.quantidade) {
    const pendencia = pendenciaDoLote({ produto: form?.produto, erroLote: form?.erroLote, loteVencido: form?.loteVencido, confirmaVencido: form?.confirmaVencido });
    if (pendencia) erros.lotes = pendencia;
  }
  return { erros };
};

/** D-PROD-282 — a escolha manual dos lotes que vai no corpo (só do estoque, com produto que controla lote). @param {any} form */
const lotesDoFormulario = (form) => {
  if (ehExterno(form) || !form?.produto?.controla_lote) return null;
  const lotes = corpoDaEscolha(form?.lotes);
  return lotes && lotes.length ? lotes : null;
};

/**
 * Corpo da PRÉVIA (A3): decimais canônicos, leitura null quando o bem não tem
 * contador, textos aparados ou null. Recusa (lança) o que não converte —
 * `validarFormulario` vem antes. D-PROD-162: `quantidade` na unidade do
 * Produto; sem `tipo_combustivel_id` (o servidor responderia 400).
 * @param {string} empresaId @param {any} form
 */
export const montarCorpoPrevia = (empresaId, form) => {
  const quantidade = canonicoDoDigitado(form?.quantidade, LIMITES_ABASTECIMENTO.QUANTIDADE);
  if (!quantidade) throw new RangeError('quantidade_invalida');
  const contador = medidorExigeLeitura(medidorDoFormulario(form));
  const leitura = contador ? canonicoDoDigitado(form?.medidor_leitura, LIMITES_ABASTECIMENTO.LEITURA) : null;
  /** @type {Record<string, unknown>} */
  const corpo = {
    empresa_id: empresaId,
    bem_id: idDe(form?.bem),
    tanque_id: idDe(form?.tanque_id),
    produto_id: idDe(form?.produto),
    local_estoque_id: idDe(form?.local_estoque_id),
    data_operacional: texto(form?.data_operacional),
    quantidade,
    medidor_leitura: leitura,
    tanque_cheio: form?.tanque_cheio === true,
    observacao: textoOuNulo(form?.observacao),
    referencia_externa: textoOuNulo(form?.referencia_externa),
  };
  // D-PROD-211 — posto externo: `origem` e o valor total da nota; o local NÃO vai (o servidor recusaria).
  // Estoque da fazenda: o corpo de sempre (a origem padrão do servidor é ESTOQUE).
  if (ehExterno(form)) {
    const custo = canonicoDoDigitado(form?.custo_total, LIMITES_CUSTO_EXTERNO);
    if (!custo) throw new RangeError('custo_total_invalido');
    delete corpo.local_estoque_id;
    corpo.origem = ORIGEM_EXTERNO;
    corpo.custo_total = custo;
  }
  // D-PROD-282 em todas as telas: a escolha manual dos lotes (sem ela, o servidor aplica o FEFO).
  const lotes = lotesDoFormulario(form);
  if (lotes) corpo.lotes = lotes;
  return corpo;
};

/**
 * Corpo da CONFIRMAÇÃO (A4) SEM `operation_id` (o serviço põe a chave
 * persistente): EXATAMENTE o da prévia. D-PROD-162: sem fator, o plano não
 * acrescenta nada ao corpo (o servidor relê tudo sob as travas); ele só tem
 * de existir — sem revisão não há confirmação.
 * @param {string} empresaId @param {any} form @param {any} plano
 */
export const montarCorpoConfirmacao = (empresaId, form, plano) => {
  if (!plano || typeof plano !== 'object') throw new RangeError('plano_ausente');
  return montarCorpoPrevia(empresaId, form);
};

/**
 * Corpo do CANCELAMENTO (A5) SEM `operation_id`.
 * @param {string} empresaId @param {any} registro @param {string} motivo
 */
export const montarCorpoCancelamento = (empresaId, registro, motivo) => ({ empresa_id: empresaId, versao: registro?.versao, motivo: texto(motivo) });

/**
 * Assinatura estável do que a prévia viu: se mudar depois da prévia, a prévia
 * deixa de valer (o botão Confirmar some até uma prévia nova).
 * @param {any} form
 */
export const assinaturaDoFormulario = (form) =>
  JSON.stringify([
    idDe(form?.bem),
    idDe(form?.tanque_id),
    idDe(form?.produto),
    idDe(form?.local_estoque_id),
    texto(form?.data_operacional),
    canonicoDoDigitado(form?.quantidade, LIMITES_ABASTECIMENTO.QUANTIDADE) ?? texto(form?.quantidade),
    origemDe(form),
    ehExterno(form) ? (canonicoDoDigitado(form?.custo_total, LIMITES_CUSTO_EXTERNO) ?? texto(form?.custo_total)) : null,
    canonicoDoDigitado(form?.medidor_leitura, LIMITES_ABASTECIMENTO.LEITURA) ?? texto(form?.medidor_leitura),
    form?.tanque_cheio === true,
    texto(form?.observacao),
    texto(form?.referencia_externa),
    // D-PROD-282: a escolha dos lotes (só quando há) — mudou depois da revisão, revisa de novo.
    ...(lotesDoFormulario(form) ? [JSON.stringify(lotesDoFormulario(form))] : []),
  ]);

// ─── Exibição (texto canônico → pt-BR, sem float) ───────────────────────

/** "80.0000" → "80,0000" (4 casas fixas). @param {unknown} v */
export const formatarLitros = (v) => formatarNumero(v, { locale: LOCALE_ABASTECIMENTO, casasMin: 4, casasMax: 4 });
/** Litros sem zeros à direita ("180.0000" → "180"; "80.5000" → "80,5"). @param {unknown} v */
export const formatarLitrosCurto = (v) => formatarNumero(v, { locale: LOCALE_ABASTECIMENTO, casasMin: 0, casasMax: 4 });
/**
 * Quantidade na unidade do Produto, 4 casas fixas: ("120.0000", "L") →
 * "120,0000 L"; ("80.0000", "KG") → "80,0000 kg" (SACO também em kg). Sem
 * unidade conhecida, só o número.
 * @param {unknown} v @param {unknown} unidade
 */
export const formatarQuantidade = (v, unidade) => {
  const numero = formatarNumero(v, { locale: LOCALE_ABASTECIMENTO, casasMin: 4, casasMax: 4 });
  const rotulo = rotuloDaUnidade(unidade);
  return rotulo ? `${numero} ${rotulo}` : numero;
};
/** Como `formatarQuantidade`, sem zeros à direita ("80.0000", "L" → "80 L"). @param {unknown} v @param {unknown} unidade */
export const formatarQuantidadeCurta = (v, unidade) => {
  const numero = formatarNumero(v, { locale: LOCALE_ABASTECIMENTO, casasMin: 0, casasMax: 4 });
  const rotulo = rotuloDaUnidade(unidade);
  return rotulo ? `${numero} ${rotulo}` : numero;
};
/** Leitura do medidor ("1550.5000" → "1.550,5"). @param {unknown} v */
export const formatarLeitura = (v) => formatarNumero(v, { locale: LOCALE_ABASTECIMENTO, casasMin: 0, casasMax: 4 });
/** Custo em reais (até 4 casas: "5.2768" → "R$ 5,2768"; "354.6000" → "R$ 354,60"). @param {unknown} v */
export const formatarCusto = (v) => formatarMoeda(v, { casasMax: 4 });
/** @param {unknown} v */
export const formatarDiaAbastecimento = (v) => formatarDia(v, LOCALE_ABASTECIMENTO);

/** Unidade legível do medidor. */
export const UNIDADE_MEDIDOR = Object.freeze(/** @type {Record<string, string>} */ ({ HORIMETRO: 'h', ODOMETRO: 'km', CICLOS: 'ciclos' }));
/** Rótulo do campo de leitura conforme o medidor. */
export const ROTULO_LEITURA = Object.freeze(/** @type {Record<string, string>} */ ({ get HORIMETRO() { return t("machinery.horimetroH", "Horímetro (h)"); }, get ODOMETRO() { return t("machinery.odometroKm", "Odômetro (km)"); }, get CICLOS() { return t("machinery.ciclos2", "Ciclos"); } }));

/**
 * D-PROD-211 — o snapshot do medidor gravado na confirmação (e devolvido pela
 * prévia, sem gravar): leitura anterior, avanço desde ela e se o intervalo é
 * confiável. Lê os campos do próprio objeto e, na falta, os de `medidor`.
 * `null` quando o objeto não traz nenhum deles (servidor antigo / sem contador).
 * @param {any} obj
 * @returns {{ anterior: string|null, delta: string|null, confiavel: boolean } | null}
 */
export const snapshotDoMedidor = (obj) => {
  if (!obj || typeof obj !== 'object') return null;
  const m = obj.medidor && typeof obj.medidor === 'object' ? obj.medidor : {};
  /** @param {string} k */
  const de = (k) => (Object.prototype.hasOwnProperty.call(obj, k) ? obj[k] : Object.prototype.hasOwnProperty.call(m, k) ? m[k] : undefined);
  const anterior = de('medidor_leitura_anterior');
  const delta = de('medidor_delta');
  const confiavel = de('intervalo_confiavel');
  if (anterior === undefined && delta === undefined && confiavel === undefined) return null;
  return { anterior: ehCanonico(anterior) ? /** @type {string} */ (anterior) : null, delta: ehCanonico(delta) ? /** @type {string} */ (delta) : null, confiavel: confiavel === true };
};

/** "Sim" / "Não" do intervalo confiável (sem leitura anterior: "Não (sem leitura anterior)"). @param {ReturnType<typeof snapshotDoMedidor>} s */
export const textoDoIntervaloConfiavel = (s) => (!s ? '—' : s.confiavel ? t("common.sim", "Sim") : s.anterior ? t("common.nao", "Não") : t("machinery.naoSemLeituraAnterior", "Não (sem leitura anterior)"));

/** Centro de custo do snapshot ("—" sem ele). @param {any} registro */
export const rotuloDoCentroDeCusto = (registro) => texto(registro?.centro_custo?.nome) || '—';

/** "TP-02 — Trator TP-02" (ou só o nome). @param {any} bem */
export const rotuloDoBem = (bem) => {
  if (!bem || typeof bem !== 'object') return '';
  const codigo = texto(bem.codigo_frota);
  const nome = texto(bem.nome);
  return codigo && nome ? `${codigo} — ${nome}` : codigo || nome || (bem.numero != null ? t("machinery.bemN", "Bem nº {{numero}}", { numero: bem.numero }) : '');
};

/**
 * Totais EXATOS (BigInt) dos abastecimentos CONFIRMADOS de uma lista, POR
 * UNIDADE (litros e quilos nunca se somam): "0.1" + "0.2" = "0.3", nunca
 * 0,30000000000000004. `totais` só traz as unidades presentes, L antes de KG.
 * @param {any[]} itens
 * @returns {{ quantidade: number, totais: Array<{ unidade: 'L'|'KG', total: string }> }}
 */
export const totaisConfirmados = (itens) => {
  const confirmados = (Array.isArray(itens) ? itens : []).filter((i) => i?.status === 'CONFIRMADO');
  /** @type {Array<{ unidade: 'L'|'KG', total: string }>} */
  const totais = [];
  for (const unidade of /** @type {Array<'L'|'KG'>} */ (UNIDADES_ABASTECIMENTO)) {
    const valores = confirmados.filter((i) => i?.unidade === unidade).map((i) => i.quantidade).filter(ehCanonico);
    if (valores.length) totais.push({ unidade, total: somar(valores, 4) });
  }
  return { quantidade: confirmados.length, totais };
};

/**
 * D-PROD-567: `totais` que o servidor devolve na 1ª página da listagem (todos os confirmados que atendem
 * aos filtros, não só as páginas carregadas), no mesmo formato de `totaisConfirmados`. Fora do formato: null.
 * @param {unknown} bruto
 * @returns {{ quantidade: number, totais: Array<{ unidade: 'L'|'KG', total: string }> } | null}
 */
export const totaisDaListagem = (bruto) => {
  const b = /** @type {any} */ (bruto);
  if (!b || typeof b !== 'object' || !Number.isInteger(b.quantidade) || b.quantidade < 0 || !Array.isArray(b.totais)) return null;
  /** @type {Array<{ unidade: 'L'|'KG', total: string }>} */
  const totais = [];
  for (const unidade of /** @type {Array<'L'|'KG'>} */ (UNIDADES_ABASTECIMENTO)) {
    const t = b.totais.find((/** @type {any} */ x) => x && x.unidade === unidade);
    if (!t) continue;
    if (!ehCanonico(t.total)) return null;
    totais.push({ unidade, total: String(t.total) });
  }
  return { quantidade: b.quantidade, totais };
};

// ─── Conferência das respostas (§6.1) ───────────────────────────────────

const RE_4 = /^\d+\.\d{4}$/;
const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;

/** @param {unknown} v @returns {v is Record<string, any>} */
const ehObjeto = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * @param {string[]} violacoes @param {string} onde
 * @param {Record<string, any>} obj @param {string[]} chaves
 */
const exigirChaves = (violacoes, onde, obj, chaves) => {
  for (const k of chaves) if (!Object.prototype.hasOwnProperty.call(obj, k)) violacoes.push(t("machinery.ausente", "{{onde}}.{{k}}: ausente", { onde, k }));
};
/** @param {string[]} v @param {string} onde @param {unknown} valor @param {RegExp} re @param {boolean} [nulo] */
const exigirFormato = (v, onde, valor, re, nulo = false) => {
  if (nulo && valor === null) return;
  if (typeof valor !== 'string' || !re.test(valor)) v.push(t("machinery.formatoInvalido", "{{onde}}: formato inválido ({{valor}})", { onde, valor: JSON.stringify(valor) }));
};
/** @param {string[]} v @param {string} onde @param {unknown} valor @param {boolean} [nulo] */
const exigirUnidade = (v, onde, valor, nulo = false) => {
  if (nulo && valor === null) return;
  if (!ehUnidadeDeAbastecimento(valor)) v.push(t("machinery.unidadeInvalida", "{{onde}}: unidade inválida ({{valor}})", { onde, valor: JSON.stringify(valor) }));
};
/** Campos que saíram com a D-PROD-162 (fator, tipo de combustível, litros e KG separados). */
const CHAVES_REMOVIDAS = ['tipo_combustivel', 'conversao', 'quantidade_litros', 'quantidade_kg', 'kg_por_litro', 'custo_unitario_kg'];
/** @param {string[]} v @param {string} onde @param {Record<string, any>} obj */
const recusarRemovidas = (v, onde, obj) => {
  for (const k of CHAVES_REMOVIDAS) if (Object.prototype.hasOwnProperty.call(obj, k)) v.push(t("machinery.campoRemovidoPelaDProd162", "{{onde}}.{{k}}: campo removido pela D-PROD-162", { onde, k }));
};

const CHAVES_DETALHE = [
  'id', 'empresa_id', 'numero', 'status', 'versao', 'data_operacional', 'bem', 'tanque', 'produto', 'local_estoque', 'quantidade', 'unidade',
  'custo_total', 'custo_unitario', 'tanque_cheio', 'medidor', 'observacao', 'referencia_externa', 'movimentacao', 'estorno', 'fatias', 'cancelamento',
  'criado_por', 'consumo', 'efeito_cancelamento_medidor', 'created_date', 'updated_date',
];
const CHAVES_RESUMO = [
  'id', 'numero', 'status', 'versao', 'data_operacional', 'bem', 'tanque', 'produto', 'local_estoque', 'quantidade', 'unidade', 'custo_total',
  'tanque_cheio', 'medidor', 'referencia_externa', 'created_date', 'updated_date',
];
const CHAVES_PLANO = [
  'empresa_id', 'data_operacional', 'hoje', 'bem', 'tanque', 'produto', 'local_estoque', 'quantidade', 'unidade', 'confere_capacidade', 'estoque', 'fifo',
  'medidor', 'tanque_cheio', 'custo_e_estimativa',
];

/** @param {string[]} v @param {string} onde @param {any} m */
const conferirMovimento = (v, onde, m) => {
  if (m === null) return;
  if (!ehObjeto(m)) {
    v.push(t("machinery.naoEObjeto2", "{{onde}}: não é objeto", { onde }));
    return;
  }
  exigirChaves(v, onde, m, ['id', 'numero', 'status', 'tipo_movimentacao', 'tipo_detalhado', 'quantidade', 'unidade', 'valor_unitario', 'valor_total']);
  exigirFormato(v, `${onde}.quantidade`, m.quantidade, RE_4);
  exigirFormato(v, `${onde}.valor_unitario`, m.valor_unitario, RE_4);
  exigirFormato(v, `${onde}.valor_total`, m.valor_total, RE_4);
  if (m.unidade !== null && typeof m.unidade !== 'string') v.push(t("machinery.unidadeNaoETexto", "{{onde}}.unidade: não é texto", { onde }));
};

/** @param {string[]} v @param {string} onde @param {any} medidor */
const conferirMedidor = (v, onde, medidor) => {
  if (!ehObjeto(medidor)) {
    v.push(t("machinery.naoEObjeto2", "{{onde}}: não é objeto", { onde }));
    return;
  }
  exigirFormato(v, `${onde}.leitura`, medidor.leitura, RE_4, true);
  if (medidor.tipo === 'SEM_MEDIDOR' && medidor.leitura !== null) v.push(t("machinery.leituraSemMedidorComLeitura", "{{onde}}.leitura: SEM_MEDIDOR com leitura", { onde }));
};

/** @param {string[]} v @param {string} onde @param {any} fatias */
const conferirFatias = (v, onde, fatias) => {
  if (!Array.isArray(fatias)) {
    v.push(t("machinery.naoELista", "{{onde}}: não é lista", { onde }));
    return;
  }
  fatias.forEach((f, i) => {
    const o = `${onde}[${i}]`;
    if (!ehObjeto(f)) {
      v.push(t("machinery.naoEObjeto3", "{{o}}: não é objeto", { o }));
      return;
    }
    if (!Number.isInteger(f.ordem)) v.push(t("machinery.ordemNaoEInteiro", "{{o}}.ordem: não é inteiro", { o }));
    exigirFormato(v, `${o}.data_lote`, f.data_lote, RE_DIA, true);
    exigirFormato(v, `${o}.quantidade`, f.quantidade, RE_4);
    exigirFormato(v, `${o}.custo_unitario`, f.custo_unitario, RE_4);
    exigirFormato(v, `${o}.valor`, f.valor, RE_4);
  });
};

/** @param {string[]} v @param {string} onde @param {any} c */
const conferirConsumoDoAbastecimento = (v, onde, c) => {
  if (!ehObjeto(c)) {
    v.push(t("machinery.naoEObjeto2", "{{onde}}: não é objeto", { onde }));
    return;
  }
  exigirChaves(v, onde, c, ['situacao', 'motivo', 'metrica', 'unidade_metrica', 'intervalo', 'quantidade', 'unidade', 'valor']);
  if (!['CALCULADO', 'DADOS_INSUFICIENTES', 'NAO_APLICAVEL'].includes(c.situacao)) v.push(`${onde}.situacao: inválida`);
  exigirFormato(v, `${onde}.valor`, c.valor, RE_4, true);
  exigirFormato(v, `${onde}.quantidade`, c.quantidade, RE_4, true);
  exigirFormato(v, `${onde}.intervalo`, c.intervalo, RE_4, true);
  exigirUnidade(v, `${onde}.unidade`, c.unidade, true);
  if (Object.prototype.hasOwnProperty.call(c, 'litros')) v.push(t("machinery.litrosCampoRemovidoPelaDProd1622", "{{onde}}.litros: campo removido pela D-PROD-162", { onde }));
};

/**
 * D-PROD-211 — os campos novos, quando vêm: origem, centro de custo (objeto ou null; D-PROD-383: a atividade e o
 * lançamento saíram) e o snapshot do medidor (texto de 4 casas ou null;
 * booleano). Ausentes não violam (servidor anterior à fatia).
 * @param {string[]} v @param {string} onde @param {any} d
 */
const conferirVinculo = (v, onde, d) => {
  if (Object.prototype.hasOwnProperty.call(d, 'origem') && !ORIGENS_ABASTECIMENTO.includes(d.origem)) v.push(t("machinery.origemInvalida", "{{onde}}.origem: inválida ({{origem}})", { onde, origem: JSON.stringify(d.origem) }));
  for (const k of ['centro_custo']) {
    if (Object.prototype.hasOwnProperty.call(d, k) && d[k] !== null && !ehObjeto(d[k])) v.push(t("machinery.naoEObjeto", "{{onde}}.{{k}}: não é objeto", { onde, k }));
  }
  if (Object.prototype.hasOwnProperty.call(d, 'medidor_leitura_anterior')) exigirFormato(v, `${onde}.medidor_leitura_anterior`, d.medidor_leitura_anterior, RE_4, true);
  if (Object.prototype.hasOwnProperty.call(d, 'medidor_delta')) exigirFormato(v, `${onde}.medidor_delta`, d.medidor_delta, RE_4, true);
  if (Object.prototype.hasOwnProperty.call(d, 'intervalo_confiavel') && typeof d.intervalo_confiavel !== 'boolean') v.push(t("machinery.intervaloConfiavelNaoEBooleano", "{{onde}}.intervalo_confiavel: não é booleano", { onde }));
};

/** @param {string[]} v @param {string} onde @param {any} d @param {boolean} detalhe */
const conferirAbastecimento = (v, onde, d, detalhe) => {
  exigirChaves(v, onde, d, detalhe ? CHAVES_DETALHE : CHAVES_RESUMO);
  recusarRemovidas(v, onde, d);
  if (!STATUS_ABASTECIMENTO.includes(d.status)) v.push(t("machinery.statusInvalido", "{{onde}}.status: inválido ({{status}})", { onde, status: JSON.stringify(d.status) }));
  if (!Number.isInteger(d.versao) || d.versao < 1) v.push(`${onde}.versao: inválida`);
  exigirFormato(v, `${onde}.data_operacional`, d.data_operacional, RE_DIA);
  exigirFormato(v, `${onde}.quantidade`, d.quantidade, RE_4);
  exigirUnidade(v, `${onde}.unidade`, d.unidade);
  exigirFormato(v, `${onde}.custo_total`, d.custo_total, RE_4);
  if (typeof d.tanque_cheio !== 'boolean') v.push(t("machinery.tanqueCheioNaoEBooleano", "{{onde}}.tanque_cheio: não é booleano", { onde }));
  conferirMedidor(v, `${onde}.medidor`, d.medidor);
  conferirVinculo(v, onde, d);
  if (!detalhe) return;
  exigirFormato(v, `${onde}.custo_unitario`, d.custo_unitario, RE_4);
  if (ehObjeto(d.tanque)) exigirFormato(v, `${onde}.tanque.capacidade_litros`, d.tanque.capacidade_litros, RE_4, true);
  conferirMovimento(v, `${onde}.movimentacao`, d.movimentacao);
  // D-PROD-211: o posto externo não tem movimento de estoque (nem estorno); o do estoque continua obrigatório.
  const externo = d.origem === 'EXTERNO';
  if (externo && (d.movimentacao !== null || d.estorno !== null || d.local_estoque !== null)) v.push(t("machinery.externoComMovimentoEstornoOuLocalDe", "{{onde}}: EXTERNO com movimento, estorno ou local de estoque", { onde }));
  if (!externo && d.movimentacao === null) v.push(`${onde}.movimentacao: ausente`);
  conferirMovimento(v, `${onde}.estorno`, d.estorno);
  if (d.status === 'CANCELADO' && ((!externo && d.estorno === null) || d.cancelamento === null)) v.push(t("machinery.canceladoSemEstornoCancelamento", "{{onde}}: CANCELADO sem estorno/cancelamento", { onde }));
  if (d.status === 'CONFIRMADO' && (d.estorno !== null || d.cancelamento !== null)) v.push(t("machinery.confirmadoComEstornoCancelamento", "{{onde}}: CONFIRMADO com estorno/cancelamento", { onde }));
  conferirFatias(v, `${onde}.fatias`, d.fatias);
  conferirConsumoDoAbastecimento(v, `${onde}.consumo`, d.consumo);
};

/** @param {string[]} v @param {any} r */
const conferirPrevia = (v, r) => {
  if (!Array.isArray(r.bloqueios)) v.push('bloqueios: não é lista');
  else {
    r.bloqueios.forEach((/** @type {any} */ b, /** @type {number} */ i) => {
      if (!ehObjeto(b) || typeof b.code !== 'string') v.push(`bloqueios[${i}].code: ausente`);
    });
  }
  const p = r.plano;
  if (!ehObjeto(p)) {
    v.push('plano: não é objeto');
    return;
  }
  exigirChaves(v, 'plano', p, CHAVES_PLANO);
  recusarRemovidas(v, 'plano', p);
  exigirFormato(v, 'plano.data_operacional', p.data_operacional, RE_DIA);
  exigirFormato(v, 'plano.hoje', p.hoje, RE_DIA);
  exigirFormato(v, 'plano.quantidade', p.quantidade, RE_4);
  exigirUnidade(v, 'plano.unidade', p.unidade, true);
  if (typeof p.confere_capacidade !== 'boolean') v.push('plano.confere_capacidade: não é booleano');
  else if (p.confere_capacidade !== (p.unidade === 'L')) v.push('plano.confere_capacidade: só vale para Produto em L');
  if (ehObjeto(p.tanque)) exigirFormato(v, 'plano.tanque.capacidade_litros', p.tanque.capacidade_litros, RE_4, true);
  if (ehObjeto(p.estoque)) {
    exigirFormato(v, 'plano.estoque.saldo_local', p.estoque.saldo_local, RE_4);
    exigirFormato(v, 'plano.estoque.estoque_atual', p.estoque.estoque_atual, RE_4);
    exigirUnidade(v, 'plano.estoque.unidade', p.estoque.unidade);
  }
  if (ehObjeto(p.fifo)) {
    exigirFormato(v, 'plano.fifo.disponivel', p.fifo.disponivel, RE_4);
    exigirFormato(v, 'plano.fifo.custo_total_estimado', p.fifo.custo_total_estimado, RE_4, true);
    exigirFormato(v, 'plano.fifo.custo_unitario_estimado', p.fifo.custo_unitario_estimado, RE_4, true);
    conferirFatias(v, 'plano.fifo.fatias', p.fifo.fatias);
  }
  if (ehObjeto(p.medidor)) exigirFormato(v, 'plano.medidor.leitura', p.medidor.leitura, RE_4, true);
};

/** @param {string[]} v @param {any} r */
const conferirConsumo = (v, r) => {
  exigirChaves(v, 'consumo', r, ['bem', 'situacao_geral', 'metodologia', 'intervalos']);
  if (!['DISPONIVEL', 'NAO_APLICAVEL'].includes(r.situacao_geral)) v.push('consumo.situacao_geral: inválida');
  (Array.isArray(r.intervalos) ? r.intervalos : []).forEach((/** @type {any} */ it, /** @type {number} */ i) => {
    const o = `consumo.intervalos[${i}]`;
    if (!['CALCULADO', 'DADOS_INSUFICIENTES'].includes(it?.situacao)) v.push(`${o}.situacao: inválida`);
    exigirFormato(v, `${o}.valor`, it?.valor, RE_4, true);
    exigirFormato(v, `${o}.quantidade`, it?.quantidade, RE_4, true);
    exigirFormato(v, `${o}.intervalo`, it?.intervalo, RE_4, true);
    exigirUnidade(v, `${o}.unidade`, it?.unidade ?? null, true);
    if (ehObjeto(it) && !Object.prototype.hasOwnProperty.call(it, 'unidade_metrica')) v.push(`${o}.unidade_metrica: ausente`);
    if (ehObjeto(it) && Object.prototype.hasOwnProperty.call(it, 'litros')) v.push(t("machinery.litrosCampoRemovidoPelaDProd162", "{{o}}.litros: campo removido pela D-PROD-162", { o }));
  });
};

/**
 * Violações do contrato §6.1 (revisto pela D-PROD-162) numa resposta do
 * servidor (lista vazia = conforme). Reconhece pela forma: prévia (`plano`),
 * página (`items`), consumo (`intervalos`) ou detalhe.
 * @param {unknown} body
 * @returns {string[]}
 */
export const conferirRespostaAbastecimento = (body) => {
  /** @type {string[]} */
  const v = [];
  if (!ehObjeto(body)) return ['resposta: não é objeto'];
  if (Object.prototype.hasOwnProperty.call(body, 'plano')) conferirPrevia(v, body);
  else if (Array.isArray(body.items)) {
    body.items.forEach((/** @type {any} */ item, /** @type {number} */ i) => {
      if (!ehObjeto(item)) v.push(`items[${i}]: não é objeto`);
      else conferirAbastecimento(v, `items[${i}]`, item, false);
    });
  } else if (Array.isArray(body.intervalos)) conferirConsumo(v, body);
  else conferirAbastecimento(v, 'abastecimento', body, true);
  return v;
};
