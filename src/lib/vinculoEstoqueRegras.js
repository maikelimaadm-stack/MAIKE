/**
 * D-PROD-724 — regras de tela da ligação entre o lançamento financeiro e o documento do Estoque (D-PROD-671, 673 e
 * 674): a compra se liga a uma ENTRADA e a venda a uma SAÍDA. Serve às duas portas (Lançamentos financeiros e
 * Estoque). Só lê o que o servidor devolve; quem decide é ele.
 */
import { comparar, ehCanonico, formatarNumero, somar } from './dinheiroDecimal.js';
import { formatarDia } from './diaCivil.js';
import { t } from '@/lib/i18n';

/** O lançamento dá a entrada (ou a saída) no estoque. */
export const EFEITO_GERA = 'GERA';
/** A mercadoria já entrou (ou saiu) por um documento do Estoque: o lançamento só se liga a ele. */
export const EFEITO_VINCULADO = 'VINCULADO';
/** Só no financeiro: nada muda no estoque. */
export const EFEITO_NENHUM = 'NENHUM';

/** @param {any} v @returns {any[]} */
const lista = (v) => (Array.isArray(v) ? v : []);

/** As mercadorias do lançamento. @param {any} registro */
const mercadoriasDe = (registro) => lista(registro?.itens).filter((i) => i?.tipo_item === 'MERCADORIA');

/**
 * O efeito do lançamento no estoque, ou `null` quando ele não tem mercadoria. Sem o campo (servidor antigo ou
 * lançamento anterior), o lançamento com mercadoria sempre mexeu no estoque. @param {any} registro
 * @returns {string|null}
 */
export const efeitoNoEstoque = (registro) => (mercadoriasDe(registro).length ? registro?.efeito_estoque ?? EFEITO_GERA : null);

/** Desfazer (cancelar, excluir, corrigir) este lançamento mexe no estoque? @param {any} registro */
export const mexeuNoEstoque = (registro) => efeitoNoEstoque(registro) === EFEITO_GERA;

/** "entrada" na compra, "saída" na venda. @param {string|null|undefined} direcao */
export const nomeDoDocumento = (direcao) => (direcao === 'RECEBER' ? t("inventory.saida2", "saída") : t("inventory.entrada2", "entrada"));

/** "entrada nº 12" do documento ligado, ou ''. @param {any} registro */
export const documentoLigado = (registro) => {
  const v = registro?.vinculo_estoque;
  if (!v?.id) return '';
  if (v.numero == null || !String(v.numero)) return v.tipo === 'saida' ? t("inventory.saida2", "saída") : t("inventory.entrada2", "entrada");
  return v.tipo === 'saida' ? t("inventory.saidaN2", "saída nº {{numero}}", { numero: v.numero }) : t("inventory.entradaN2", "entrada nº {{numero}}", { numero: v.numero });
};

/** As três escolhas da confirmação. @param {string|null|undefined} direcao */
export const opcoesDoEfeito = (direcao) => {
  const venda = direcao === 'RECEBER';
  return [
    { value: EFEITO_GERA, label: venda ? t("inventory.darSaidaAgora", "Dar saída agora") : t("inventory.darEntradaAgora", "Dar entrada agora") },
    { value: EFEITO_VINCULADO, label: venda ? t("inventory.jaSaiu", "Já saiu") : t("inventory.jaEntrou", "Já entrou") },
    { value: EFEITO_NENHUM, label: t("inventory.soNoFinanceiro", "Só no financeiro") },
  ];
};

/** O que a escolha faz, em uma frase. @param {string} efeito @param {string|null|undefined} direcao */
export const explicacaoDoEfeito = (efeito, direcao) => {
  const doc = nomeDoDocumento(direcao);
  const venda = direcao === 'RECEBER';
  if (efeito === EFEITO_VINCULADO) return (venda ? t("inventory.aMercadoriaJaSaiuPorUmaDo", "A mercadoria já saiu por uma {{doc}} do Estoque: escolha qual. O estoque não muda.", { doc }) : t("inventory.aMercadoriaJaEntrouPorUmaDo", "A mercadoria já entrou por uma {{doc}} do Estoque: escolha qual. O estoque não muda.", { doc }));
  if (efeito === EFEITO_NENHUM) return t("inventory.oEstoqueNaoMudaAgoraDepoisVoce", "O estoque não muda agora. Depois você liga este lançamento à {{doc}} do Estoque.", { doc });
  return venda ? t("inventory.aMercadoriaSaiDoEstoqueAoConfirmar", "A mercadoria sai do estoque ao confirmar.") : t("inventory.aMercadoriaEntraNoEstoqueAoConfirmar", "A mercadoria entra no estoque ao confirmar.");
};

/**
 * O documento manual do Estoque que a prévia apontou com o mesmo número ("já entrou por ela"), para oferecer a ligação.
 * @param {any[]} bloqueios @returns {{ id: string, numero: string }|null}
 */
export const documentoDoBloqueio = (bloqueios) => {
  for (const b of lista(bloqueios)) {
    const d = b?.details ?? {};
    const reason = b?.reason ?? d.reason;
    if (reason === 'documento_de_entrada_manual' && d.entrada_id) return { id: String(d.entrada_id), numero: String(d.entrada_numero ?? '') };
    if (reason === 'documento_de_saida_manual' && d.saida_id) return { id: String(d.saida_id), numero: String(d.saida_numero ?? '') };
  }
  return null;
};

/** Soma por produto, na unidade de estoque; `null` quando algum número não veio. @param {any[]} itens */
const quantidadePorProduto = (itens) => {
  /** @type {Map<string, { nome: string, q: string|null, unidade: string }>} */
  const mapa = new Map();
  for (const i of itens) {
    const id = String(i?.produto_id ?? '');
    const valor = i?.quantidade_estoque ?? null;
    const atual = mapa.get(id);
    const q = valor != null && ehCanonico(String(valor)) && (!atual || atual.q != null) ? somar([atual?.q ?? '0', String(valor)], 4) : null;
    mapa.set(id, { nome: String(i?.produto_nome ?? atual?.nome ?? ''), q, unidade: String(i?.unidade_estoque ?? i?.produto_unidade_estoque ?? atual?.unidade ?? '') });
  }
  return mapa;
};

const comUnidade = (/** @type {string} */ q, /** @type {string} */ unidade, /** @type {string|undefined} */ locale) =>
  `${formatarNumero(q, { locale, casasMin: 0, casasMax: 4 })}${unidade ? ` ${unidade === 'KG' ? 'kg' : unidade}` : ''}`;

/**
 * Confere na tela o documento escolhido contra o lançamento, antes de enviar: `erro` é o que o servidor recusaria (outro
 * fornecedor, produto que falta no documento) e `avisos` é o que ele aceita e avisa (quantidade diferente).
 * @param {any} registro o lançamento (detalhe) @param {any} documento a linha da lista de entradas ou saídas
 * @param {{ locale?: string }} [c]
 * @returns {{ erro: string, avisos: string[] }}
 */
export const conferirDocumento = (registro, documento, c = {}) => {
  if (!documento) return { erro: '', avisos: [] };
  const doc = nomeDoDocumento(registro?.direcao);
  if (registro?.direcao !== 'RECEBER' && documento.fornecedor_id && registro?.parceiro_id && String(documento.fornecedor_id) !== String(registro.parceiro_id)) {
    return { erro: t("inventory.estaEntradaEDeOutroFornecedor2", "Esta entrada é de outro fornecedor{{valor}}.", { valor: documento.fornecedor_nome ? ` (${documento.fornecedor_nome})` : '' }), avisos: [] };
  }
  // Sem as linhas (o documento veio só com número), quem confere é o servidor.
  if (!lista(documento.itens).length) return { erro: '', avisos: [] };
  const noDocumento = quantidadePorProduto(documento.itens);
  const noLancamento = quantidadePorProduto(mercadoriasDe(registro));
  for (const [id, m] of noLancamento) if (!noDocumento.has(id)) return { erro: t("inventory.naoEstaNesta", "{{nome}} não está nesta {{doc}}.", { nome: m.nome || t("inventory.umProdutoDoLancamento", "Um produto do lançamento"), doc }), avisos: [] };
  /** @type {string[]} */
  const avisos = [];
  for (const [id, m] of noLancamento) {
    const d = /** @type {any} */ (noDocumento.get(id));
    if (m.q == null || d.q == null || comparar(m.q, d.q) === 0) continue;
    const unidade = d.unidade || m.unidade;
    avisos.push(t("inventory.quantidadeDiferenteEmNoLancamentoENa", "Quantidade diferente em {{nome}}: {{q}} no lançamento e {{q2}} na {{doc}}.", { nome: m.nome || d.nome || t("inventory.umProduto2", "um produto"), q: comUnidade(m.q, unidade, c.locale), q2: comUnidade(d.q, unidade, c.locale), doc }));
  }
  return { erro: '', avisos };
};

/** O nome do documento na lista: "Entrada nº 12". @param {any} o @param {string|null|undefined} direcao */
export const rotuloDoDocumento = (o, direcao) => (direcao === 'RECEBER' ? t("inventory.saidaN", "Saída nº {{numero}}", { numero: o?.numero ?? '—' }) : t("inventory.entradaN", "Entrada nº {{numero}}", { numero: o?.numero ?? '—' }));

/** "21/12/2026 · doc. 123 · Fornecedor · Ureia" @param {any} o @param {string|undefined} [locale] */
export const detalheDoDocumento = (o, locale) => {
  const itens = lista(o?.itens);
  const produtos = [...new Set(itens.map((i) => String(i?.produto_nome ?? '')).filter(Boolean))];
  return [
    formatarDia(o?.data_entrada ?? o?.data_saida, locale),
    o?.documento_numero ? t("inventory.doc", "doc. {{numero}}", { numero: o.documento_numero }) : '',
    o?.fornecedor_nome ?? '',
    produtos.slice(0, 2).join(', ') + (produtos.length > 2 ? t("inventory.eMais2", " e mais {{n}}", { n: produtos.length - 2 }) : ''),
  ].filter((x) => x && x !== '—').join(' · ');
};

const ORIGEM_SEMELHANTE = /** @type {Record<string, string>} */ ({ get entrada() { return t("inventory.entrada2", "entrada"); }, get saida() { return t("inventory.saida2", "saída"); }, get lancamento() { return t("inventory.lancamento2", "lançamento"); } });

/**
 * Os avisos que o servidor devolve junto do que gravou (nunca bloqueiam), em português: documento parecido e quantidade
 * diferente. O texto do servidor não é exibido.
 * @param {any} avisos @param {{ locale?: string, itens?: any[], direcao?: string|null }} [c] `itens`: linhas com `produto_id` e `produto_nome`
 * @returns {Array<{ titulo: string, texto: string }>}
 */
export const mensagensDosAvisos = (avisos, c = {}) => {
  /** @type {Array<{ titulo: string, texto: string }>} */
  const saida = [];
  for (const a of lista(avisos)) {
    if (a?.codigo === 'documento_semelhante') {
      const quais = lista(a.semelhantes).map((s) => t("inventory.nDocumentoSemelhante", "{{origem}} nº {{numero}}{{valor}}", { origem: ORIGEM_SEMELHANTE[String(s?.origem)] ?? t("inventory.documento2", "documento"), numero: s?.numero ?? '—', valor: s?.documento ? t("inventory.doc2", " (doc. {{documento}})", { documento: s.documento }) : '' }));
      saida.push({ titulo: t("inventory.documentoParecido", "Documento parecido"), texto: (quais.length ? t("inventory.jaExisteConfiraSeNaoEA", "Já existe {{quais}}. Confira se não é a mesma nota.", { quais: quais.join(', ') }) : t("inventory.jaExisteUmDocumentoParecidoConfiraSe", "Já existe um documento parecido. Confira se não é a mesma nota.")) });
    } else if (a?.codigo === 'quantidade_diferente_do_estoque') {
      const item = lista(c.itens).find((i) => String(i?.produto_id) === String(a.produto_id));
      const unidade = String(item?.unidade_estoque ?? item?.produto_unidade_estoque ?? '');
      const q = (/** @type {unknown} */ v) => (v != null && ehCanonico(String(v)) ? comUnidade(String(v), unidade, c.locale) : '—');
      saida.push({ titulo: t("inventory.quantidadeDiferente", "Quantidade diferente"), texto: t("inventory.noLancamentoENoEstoqueConfiraSe", "{{produto_nome}}: {{quantidade_lancamento}} no lançamento e {{quantidade_documento}} no Estoque. Confira se está certo.", { produto_nome: item?.produto_nome || t("inventory.umProduto", "Um produto"), quantidade_lancamento: q(a.quantidade_lancamento), quantidade_documento: q(a.quantidade_documento) }) });
    }
  }
  return saida;
};

/**
 * Recusa `OPERACAO_VINCULO_ESTOQUE_INVALIDO` em português. @param {string|null} reason @param {Record<string, any>} details
 * @param {string|null|undefined} [direcao]
 */
export const mensagemDoVinculoInvalido = (reason, details = {}, direcao = null) => {
  const venda = direcao === 'RECEBER';
  const doc = !direcao ? t("inventory.oDocumento", "o documento") : venda ? t("inventory.aSaida", "a saída") : t("inventory.aEntrada", "a entrada");
  const esta = !direcao ? t("inventory.esteDocumento", "Este documento") : venda ? t("inventory.estaSaida", "Esta saída") : t("inventory.estaEntrada", "Esta entrada");
  const numero = details.lancamento_numero != null && String(details.lancamento_numero) ? ` nº ${details.lancamento_numero}` : '';
  /** @type {Record<string, string>} */
  const textos = {
    sem_mercadoria: t("inventory.soOLancamentoComProdutosSeLiga", "Só o lançamento com produtos se liga ao Estoque."),
    documento_inexistente: t("inventory.naoEncontreiDoEstoqueNestaFazendaEscolha", "Não encontrei {{doc}} do Estoque nesta fazenda. Escolha de novo.", { doc }),
    documento_nao_confirmado: (direcao ? t("inventory.doEstoqueFoiExcluidaEscolhaOutra", "{{esta}} do Estoque foi excluída. Escolha outra.", { esta }) : t("inventory.doEstoqueFoiExcluidoEscolhaOutro", "{{esta}} do Estoque foi excluído. Escolha outro.", { esta })),
    saldo_de_implantacao: t("inventory.oSaldoDeImplantacaoNaoECompra", "O saldo de implantação não é compra: escolha outra entrada."),
    outro_parceiro: t("inventory.estaEntradaEDeOutroFornecedor", "Esta entrada é de outro fornecedor."),
    documento_ja_vinculado: (direcao ? t("inventory.jaEstaLigadaAoLancamento", "{{esta}} já está ligada ao lançamento{{numero}}.", { esta, numero }) : t("inventory.jaEstaLigadoAoLancamento", "{{esta}} já está ligado ao lançamento{{numero}}.", { esta, numero })),
    produto_fora_do_documento: (direcao
      ? t("inventory.oProdutoDoItemNaoEstaNa", "O produto do item {{item}} não está na {{nome}} do Estoque.", { item: details.item_ordem ?? '', nome: nomeDoDocumento(direcao) })
      : t("inventory.oProdutoDoItemNaoEstaNo", "O produto do item {{item}} não está no documento do Estoque.", { item: details.item_ordem ?? '' })).replace('  ', ' '),
    so_financeiro_com_vinculo: t("inventory.escolhaEntreLigarAUmDocumentoDo", "Escolha entre ligar a um documento do Estoque e lançar só no financeiro."),
    lotes_sem_estoque: t("inventory.oLancamentoSoNoFinanceiroNaoInforma", "O lançamento só no financeiro não informa lotes."),
    lotes_com_vinculo: t("inventory.oLoteFicaNoDocumentoDoEstoque", "O lote fica no documento do Estoque: o lançamento ligado não informa lotes."),
    ja_vinculado: t("inventory.esteLancamentoJaEstaLigadoAoEstoque", "Este lançamento já está ligado ao Estoque. Recarregue para ver."),
    nao_e_so_financeiro: t("inventory.esteLancamentoJaDeuEntradaOuSaida", "Este lançamento já deu entrada ou saída no estoque: não há o que ligar."),
    nao_vinculado: t("inventory.esteLancamentoNaoEstaLigadoAoEstoque", "Este lançamento não está ligado ao Estoque. Recarregue para ver."),
    vinculado_direcao: t("inventory.oLancamentoEstaLigadoAoEstoqueDesligue", "O lançamento está ligado ao Estoque: desligue antes de trocar entre a pagar e a receber."),
  };
  return textos[String(reason)] ?? t("inventory.naoFoiPossivelLigarEsteLancamentoAo", "Não foi possível ligar este lançamento ao Estoque.");
};

const SITUACAO_FINANCEIRA = /** @type {Record<string, string>} */ ({ get EM_ABERTO() { return t("inventory.emAberto2", "em aberto"); }, get PARCIAL() { return t("inventory.pagaEmParte", "paga em parte"); }, get QUITADO() { return t("inventory.quitada", "quitada"); }, get SEM_FINANCEIRO() { return t("inventory.semParcelas", "sem parcelas"); } });

/**
 * O lançamento ligado, no detalhe da entrada ou da saída: "Conta a pagar nº 31 · em aberto (0 de 3 parcelas)". Sem
 * valores (quem só tem o Estoque não vê o financeiro). @param {any} l `lancamento_financeiro` do detalhe
 */
export const textoDoLancamentoLigado = (l) => {
  if (!l?.id) return '';
  const situacao = String(l.situacao_financeira ?? l.situacao ?? '');
  const receber = l.direcao === 'RECEBER';
  const rotulo = situacao === 'PARCIAL' && receber ? t("inventory.recebidaEmParte", "recebida em parte") : SITUACAO_FINANCEIRA[situacao] ?? '';
  const parcelas = Number.isInteger(l.parcelas) && l.parcelas > 1 && Number.isInteger(l.parcelas_quitadas) ? t("inventory.deParcelas", " ({{quitadas}} de {{total}} parcelas)", { quitadas: l.parcelas_quitadas, total: l.parcelas }) : '';
  return (receber ? t("inventory.contaAReceberN", "Conta a receber nº {{numero}}{{valor}}", { numero: l.numero ?? '—', valor: rotulo ? ` · ${rotulo}${parcelas}` : '' }) : t("inventory.contaAPagarN", "Conta a pagar nº {{numero}}{{valor}}", { numero: l.numero ?? '—', valor: rotulo ? ` · ${rotulo}${parcelas}` : '' }));
};

/**
 * Recusas de excluir ou editar a entrada/saída LIGADA (`ENTRADA_ESTOQUE_VINCULADA` / `SAIDA_ESTOQUE_VINCULADA`).
 * @param {string|null} reason @param {Record<string, any>} details @param {string} nome "entrada" ou "saída", já no idioma da tela
 */
export const mensagemDoDocumentoLigado = (reason, details, nome) => {
  const numero = details?.lancamento_numero != null && String(details.lancamento_numero) ? ` nº ${details.lancamento_numero}` : '';
  const base = t("inventory.estaEstaLigadaAoLancamentoFinanceiro", "Esta {{nome}} está ligada ao lançamento financeiro{{numero}}", { nome, numero });
  if (reason === 'outro_parceiro_do_lancamento') return t("inventory.deOutroFornecedorEmLancamentosFinanceirosUse", "{{base}}, de outro fornecedor. Em Lançamentos financeiros, use “Desligar do estoque” antes.", { base });
  if (reason === 'produto_do_lancamento_removido') return t("inventory.queTemUmProdutoQueSairiaDela", "{{base}}, que tem um produto que sairia dela. Em Lançamentos financeiros, use “Desligar do estoque” antes.", { base });
  return t("inventory.emLancamentosFinanceirosUseDesligarDoEstoque", "{{base}}. Em Lançamentos financeiros, use “Desligar do estoque” ou cancele o lançamento antes.", { base });
};
