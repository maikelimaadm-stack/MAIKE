/**
 * D-PROD-644 / D-PROD-643 — as regras puras das telas da MANUTENÇÃO DO BEM, do PLANO DE PREVENTIVA e do HISTÓRICO DA
 * MÁQUINA: rótulos, o período do filtro, o dinheiro (que só aparece quando o servidor manda), a situação do plano e a
 * permissão (espelho de `GUARDAS.manutencaoBem` do servidor). Sem React.
 */

import { canPerformAction } from "@/lib/permissions";
import { MODULO_PATRIMONIO, TELAS_PATRIMONIO } from "@/lib/patrimonioPermissions";
import { MODULO_LANCAR_ATIVIDADE, TELA_LANCAR_ATIVIDADE } from "@/components/lancar-atividade/permissaoLancar";
import { numeroBr, textosDoMedidor } from "@/components/lancar-atividade/regrasDaTela";
import { parseDecimalPtBR } from "@/domain/numeroPtBR";
import { UNIDADE_DO_MEDIDOR, ehMedidorContador } from "@/lib/patrimonioDominio";
import { diasEntre, somarDias } from "@/lib/diaCivil";
import { decimalNoCampo, dinheiroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** Número de um texto ("2,5" ou "2.5") ou número; sem número, `null`. @param {unknown} valor @returns {number|null} */
export const numeroDoTexto = (valor) => {
  if (valor === null || valor === undefined || valor === "") return null;
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  const texto = String(valor).trim();
  // O servidor manda decimal com ponto ("1250.0000"); a pessoa digita com vírgula ("1.250,5").
  const n = /^-?\d+(\.\d+)?$/.test(texto) ? Number(texto) : parseDecimalPtBR(texto);
  return n !== null && Number.isFinite(n) ? n : null;
};

/** O texto do servidor ("1250.0000") no formato do campo ("1250"; "12,5"). Sem número, "". @param {unknown} valor */
export const textoNoCampo = (valor) => {
  const n = numeroDoTexto(valor);
  return n === null ? "" : decimalNoCampo(n);
};

/** O valor em R$ veio (o servidor tira de quem não vê custos). @param {unknown} valor */
export const temValor = (valor) => valor !== undefined && valor !== null && valor !== "";

/** "R$ 1.250,50"; sem valor, "". @param {unknown} valor */
export const reais = (valor) => {
  const n = numeroDoTexto(valor);
  return n === null ? "" : dinheiroNaTela(n);
};

/** "1.250 h"; sem número, "—". @param {unknown} valor @param {string|null|undefined} unidade */
export const comUnidade = (valor, unidade) => {
  const n = numeroDoTexto(valor);
  return n === null ? "—" : `${numeroBr(n)}${unidade ? ` ${unidade}` : ""}`;
};

/** Os tipos da manutenção (o valor é o que o servidor grava). */
export const TIPOS_DA_MANUTENCAO = Object.freeze([
  { id: "CORRETIVA", get rotulo() { return t("machinery.corretiva", "CORRETIVA"); }, get detalhe() { return t("machinery.quebrouEFoiConsertada", "Quebrou e foi consertada"); } },
  { id: "PREVENTIVA", get rotulo() { return t("machinery.preventiva", "PREVENTIVA"); }, get detalhe() { return t("machinery.revisaoTrocaDeOleoGraxa", "Revisão, troca de óleo, graxa…"); } },
]);

/** "Corretiva" / "Preventiva". @param {unknown} tipo */
export const rotuloDoTipo = (tipo) => (String(tipo || "").toUpperCase() === "PREVENTIVA" ? t("machinery.preventiva2", "Preventiva") : t("machinery.corretiva2", "Corretiva"));

/** A situação da manutenção em texto. @param {unknown} situacao */
export const rotuloDaSituacao = (situacao) => (situacao === "CONCLUIDA" ? t("machinery.concluida", "Concluída") : t("machinery.aberta", "Aberta"));

/** A situação do plano: o texto e o tom da pílula. */
export const SITUACAO_DO_PLANO = Object.freeze({
  VENCIDO: { get rotulo() { return t("common.vencido", "Vencido"); }, tom: "atencao" },
  PROXIMO: { get rotulo() { return t("common.proximo", "Próximo"); }, tom: "atencao" },
  EM_DIA: { get rotulo() { return t("machinery.emDia", "Em dia"); }, tom: "ok" },
});

/** @param {unknown} situacao @returns {{ rotulo: string, tom: "ok"|"atencao"|"neutro" }} */
export const situacaoDoPlano = (situacao) =>
  /** @type {any} */ (SITUACAO_DO_PLANO)[String(situacao || "")] || { rotulo: t("machinery.semData", "Sem data"), tom: "neutro" };

/** "Próximo": falta até 10% do intervalo (a mesma fração do servidor, `planoManutencaoService`). */
const FRACAO_PERTO = 0.1;

/**
 * D-PROD-692 — o plano como ele está AGORA neste aparelho: a preventiva que espera envio já conta como feita e os dias
 * são contados até hoje, não até o dia da última cópia. É a mesma conta do servidor (`situacaoDoPlano`), que volta a
 * mandar quando a preventiva sobe. Sem `hoje`, o plano fica como veio.
 * @param {any} plano @param {any[]} manutencoes as do bem (as que esperam envio têm `_aguardando`) @param {string|null|undefined} hoje AAAA-MM-DD
 */
export const planoNoAparelho = (plano, manutencoes, hoje) => {
  if (!plano || !hoje) return plano;
  const feita = (manutencoes || [])
    .filter((m) => m?._aguardando && m.plano_id && String(m.plano_id) === String(plano.id) && (!plano.ultima_data || String(m.data) >= String(plano.ultima_data)))
    .sort((a, b) => String(b.data).localeCompare(String(a.data)))[0];
  const ultimaData = feita ? feita.data_conclusao || feita.data : plano.ultima_data;
  const proximaData = plano.intervalo_dias && ultimaData ? somarDias(String(ultimaData), Number(plano.intervalo_dias)) || null : (plano.proxima_data ?? null);
  const faltamDias = proximaData ? diasEntre(hoje, proximaData) : numeroDoTexto(plano.faltam_dias);

  const intervalo = numeroDoTexto(plano.intervalo_medidor);
  const leituraFeita = feita ? numeroDoTexto(feita.leitura) : null;
  const atual = numeroDoTexto(plano.leitura_atual);
  const leituraAtual = leituraFeita !== null && (atual === null || leituraFeita > atual) ? leituraFeita : atual;
  const faltamMedidor = leituraFeita !== null && intervalo !== null && leituraAtual !== null ? leituraFeita + intervalo - leituraAtual : numeroDoTexto(plano.faltam_medidor);

  if (faltamDias === null && faltamMedidor === null) return plano;
  const vencido = (faltamMedidor !== null && faltamMedidor <= 0) || (faltamDias !== null && faltamDias <= 0);
  const perto =
    (faltamMedidor !== null && intervalo !== null && faltamMedidor <= intervalo * FRACAO_PERTO) ||
    (faltamDias !== null && Boolean(plano.intervalo_dias) && faltamDias <= Math.ceil(Number(plano.intervalo_dias) * FRACAO_PERTO));
  return {
    ...plano,
    proxima_data: proximaData,
    faltam_dias: faltamDias,
    faltam_medidor: faltamMedidor,
    situacao: vencido ? "VENCIDO" : perto ? "PROXIMO" : "EM_DIA",
  };
};

/** A ordem da lista de planos: vencido, próximo, em dia. @param {any[]} planos */
export const planosEmOrdem = (planos) => {
  const peso = (/** @type {any} */ p) => ({ VENCIDO: 0, PROXIMO: 1, EM_DIA: 2 })[/** @type {"VENCIDO"} */ (String(p?.situacao || ""))] ?? 3;
  return [...(planos || [])].filter((p) => p?.ativo !== false).sort((a, b) => peso(a) - peso(b) || String(a.nome || "").localeCompare(String(b.nome || "")));
};

/**
 * A frase do plano: "A cada 250 h ou 180 dias · faltam 10 h".
 * @param {any} plano @param {string|null|undefined} unidade
 */
export const fraseDoPlano = (plano, unidade) => {
  const un = plano?.medidor_unidade || unidade || "";
  const intervalo = [
    numeroDoTexto(plano?.intervalo_medidor) !== null ? `${numeroBr(numeroDoTexto(plano.intervalo_medidor))} ${un}`.trim() : "",
    plano?.intervalo_dias ? t("machinery.nDias", "{{n}} dias", { n: plano.intervalo_dias }) : "",
  ]
    .filter(Boolean)
    .join(" ou ");
  const faltamMedidor = numeroDoTexto(plano?.faltam_medidor);
  const faltamDias = numeroDoTexto(plano?.faltam_dias);
  /** @param {number} n @param {string} u */
  const falta = (n, u) => (n < 0 ? `passou ${numeroBr(-n)} ${u}` : `faltam ${numeroBr(n)} ${u}`);
  const faltas = [faltamMedidor !== null ? falta(faltamMedidor, un) : "", faltamDias !== null ? falta(faltamDias, "dias") : ""].filter(Boolean).join(" · ");
  return [intervalo ? `A cada ${intervalo}` : "", faltas].filter(Boolean).join(" · ");
};

/**
 * Os textos do medidor do bem pelo cadastro (h, km ou ciclos). Sem medidor: `null`.
 * @param {{ medidor_tipo?: string|null, medidor_unidade?: string|null }|null|undefined} bem
 */
export const medidorDoBem = (bem) =>
  ehMedidorContador(bem?.medidor_tipo) ? textosDoMedidor(bem?.medidor_tipo, bem?.medidor_unidade || UNIDADE_DO_MEDIDOR[/** @type {"HORIMETRO"} */ (bem?.medidor_tipo)] || null) : null;

/**
 * O bem no formato das telas a partir do detalhe do Patrimônio (`medidor: { tipo, unidade }`) ou da opção das
 * atividades (`medidor_tipo`).
 * @param {any} bem @returns {{ id: string, nome: string, medidor_tipo: string|null, medidor_unidade: string|null }}
 */
export const bemDasTelas = (bem) => ({
  id: String(bem?.id ?? ""),
  nome: String(bem?.nome ?? ""),
  medidor_tipo: bem?.medidor_tipo ?? bem?.medidor?.tipo ?? null,
  medidor_unidade: bem?.medidor_unidade ?? bem?.medidor?.unidade ?? null,
});

/** As opções do filtro de período do histórico. */
export const PERIODOS = Object.freeze([
  { id: "30", get rotulo() { return t("machinery.ultimos30Dias", "ÚLTIMOS 30 DIAS"); } },
  { id: "90", get rotulo() { return t("machinery.ultimos90Dias", "ÚLTIMOS 90 DIAS"); } },
  { id: "ano", get rotulo() { return t("machinery.esteAno", "ESTE ANO"); } },
  { id: "12m", get rotulo() { return t("machinery.ultimos12Meses", "ÚLTIMOS 12 MESES"); } },
  { id: "tudo", get rotulo() { return t("machinery.tudo", "TUDO"); } },
]);

/** AAAA-MM-DD menos `dias`. @param {string} hoje @param {number} dias */
const diasAntes = (hoje, dias) => {
  const d = new Date(`${hoje}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - dias);
  return d.toISOString().slice(0, 10);
};

/**
 * O período do filtro em datas (`de`, `ate`), a partir do "hoje" da fazenda. "Tudo": sem datas.
 * @param {string} periodo @param {string} hoje AAAA-MM-DD @returns {{ de?: string, ate?: string }}
 */
export const datasDoPeriodo = (periodo, hoje) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(hoje || "")) || periodo === "tudo") return {};
  if (periodo === "ano") return { de: `${hoje.slice(0, 4)}-01-01`, ate: hoje };
  if (periodo === "12m") return { de: diasAntes(hoje, 364), ate: hoje };
  return { de: diasAntes(hoje, Number(periodo) - 1 || 29), ate: hoje };
};

/**
 * O que a conta pode fazer na manutenção e no plano: espelho de `GUARDAS.manutencaoBem` do servidor (a tela de Bens do
 * Patrimônio OU a de Lançar atividade, com a mesma ação de cada uma). Administrador: tudo.
 * @param {unknown} permissao a permissão efetiva @param {boolean} [admin]
 * @returns {{ ver: boolean, criar: boolean, editar: boolean, excluir: boolean }}
 */
export const permissoesDaManutencao = (permissao, admin = false) => {
  if (admin) return { ver: true, criar: true, editar: true, excluir: true };
  const bens = (/** @type {string} */ acao) => canPerformAction(permissao, TELAS_PATRIMONIO.BENS, MODULO_PATRIMONIO, acao);
  const atv = (/** @type {string} */ acao) => canPerformAction(permissao, TELA_LANCAR_ATIVIDADE, MODULO_LANCAR_ATIVIDADE, acao);
  return {
    ver: bens("visualizar") || atv("visualizar"),
    criar: bens("novo") || bens("salvar") || atv("novo"),
    editar: bens("editar") || bens("salvar") || atv("editar"),
    excluir: bens("excluir") || atv("excluir"),
  };
};

/** Linha de peça vazia do formulário. */
export const pecaVazia = () => ({ produto_id: "", local_estoque_id: "", unidade: "", quantidade: "" });

/**
 * O formulário da manutenção a partir do registro gravado (correção) ou vazio (nova).
 * @param {any} registro @param {string} hoje
 */
export const formDaManutencao = (registro, hoje) =>
  registro
    ? {
        tipo: String(registro.tipo || "CORRETIVA"),
        descricao: String(registro.descricao || ""),
        data: String(registro.data || hoje || ""),
        concluida: registro.situacao === "CONCLUIDA",
        data_conclusao: String(registro.data_conclusao || ""),
        leitura: textoNoCampo(registro.leitura),
        oficina_id: String(registro.oficina_id || ""),
        responsavel_usuario_id: String(registro.responsavel_usuario_id || ""),
        valor_mao_de_obra: textoNoCampo(registro.valor_mao_de_obra),
        valor_terceiro: textoNoCampo(registro.valor_terceiro),
        horas_parada: textoNoCampo(registro.horas_parada),
        plano_id: String(registro.plano_id || ""),
        observacao: String(registro.observacao || ""),
        itens: (registro.itens || []).map((/** @type {any} */ i) => ({
          produto_id: String(i.produto_id || ""),
          local_estoque_id: String(i.local_estoque_id || ""),
          unidade: String(i.unidade || ""),
          quantidade: textoNoCampo(i.quantidade),
        })),
      }
    : {
        tipo: "",
        descricao: "",
        data: hoje || "",
        concluida: true,
        data_conclusao: hoje || "",
        leitura: "",
        oficina_id: "",
        responsavel_usuario_id: "",
        valor_mao_de_obra: "",
        valor_terceiro: "",
        horas_parada: "",
        plano_id: "",
        observacao: "",
        itens: [],
      };

/**
 * As faltas do formulário da manutenção (os campos com erro). Peça começada tem de ter produto, depósito (da lista do
 * produto) e quantidade.
 * @param {ReturnType<typeof formDaManutencao>} form @param {(produtoId: string) => string[]} depositosValidos
 * @returns {string[]}
 */
export const faltasDaManutencao = (form, depositosValidos) => {
  const faltas = [];
  if (!form.tipo) faltas.push("tipo");
  if (!form.descricao.trim()) faltas.push("descricao");
  if (!form.data) faltas.push("data");
  if (form.concluida && !form.data_conclusao) faltas.push("data_conclusao");
  if (form.concluida && form.data_conclusao && form.data && form.data_conclusao < form.data) faltas.push("conclusao_antes");
  form.itens.forEach((i, n) => {
    const comecada = i.produto_id || i.local_estoque_id || i.quantidade;
    if (!comecada) return;
    if (!i.produto_id) faltas.push(`peca-${n}-produto`);
    if (!i.local_estoque_id || !depositosValidos(i.produto_id).includes(i.local_estoque_id)) faltas.push(`peca-${n}-deposito`);
    const q = numeroDoTexto(i.quantidade);
    if (q === null || q <= 0) faltas.push(`peca-${n}-quantidade`);
  });
  return faltas;
};

/**
 * Os dados do formulário no formato da porta (`camposDaManutencao`): a conclusão só quando concluída, o plano só na
 * preventiva e as peças completas.
 * @param {ReturnType<typeof formDaManutencao>} form
 */
export const dadosDaManutencao = (form) => ({
  ...form,
  data_conclusao: form.concluida ? form.data_conclusao : null,
  plano_id: form.tipo === "PREVENTIVA" ? form.plano_id : null,
  itens: form.itens.filter((i) => i.produto_id && i.local_estoque_id && numeroDoTexto(i.quantidade)),
});

/**
 * D-PROD-692 — os nomes que a manutenção leva só no aparelho, para o detalhe dela enquanto espera envio (o corpo só tem
 * ids). As peças vão na mesma ordem dos itens.
 * @param {any} dados o `dadosDaManutencao` @param {{ planos: any[], oficinas: Array<{ id: string, rotulo: string }>|null, responsaveis?: Array<{ id: string, rotulo: string }>|null, produtos: any[], depositos: any[] }} listas
 */
export const nomesDaManutencao = (dados, { planos, oficinas, responsaveis = null, produtos, depositos }) => {
  /** @param {any[]|null} lista @param {unknown} id */
  const achar = (lista, id) => (id ? (lista || []).find((x) => String(x?.id) === String(id)) : null);
  return {
    plano_nome: achar(planos, dados.plano_id)?.nome ?? null,
    oficina_nome: achar(oficinas, dados.oficina_id)?.rotulo ?? null,
    responsavel_nome: achar(responsaveis, dados.responsavel_usuario_id)?.rotulo ?? null,
    itens: (dados.itens || []).map((/** @type {any} */ i) => ({
      produto_nome: achar(produtos, i.produto_id)?.nome ?? null,
      local_estoque_nome: achar(depositos, i.local_estoque_id)?.nome ?? null,
    })),
  };
};

/** O formulário do plano a partir do gravado (alterar) ou vazio (novo). @param {any} plano */
export const formDoPlano = (plano) => ({
  nome: String(plano?.nome || ""),
  intervalo_medidor: textoNoCampo(plano?.intervalo_medidor),
  intervalo_dias: plano?.intervalo_dias ? String(plano.intervalo_dias) : "",
  ultima_leitura: textoNoCampo(plano?.ultima_leitura),
  ultima_data: String(plano?.ultima_data || ""),
  observacao: String(plano?.observacao || ""),
});

/**
 * As faltas do plano: o nome e pelo menos um intervalo (medidor e/ou dias), positivos. Bem sem medidor: só dias.
 * @param {ReturnType<typeof formDoPlano>} form @param {boolean} temMedidor
 */
export const faltasDoPlano = (form, temMedidor) => {
  const faltas = [];
  if (!form.nome.trim()) faltas.push("nome");
  const medidor = temMedidor ? numeroDoTexto(form.intervalo_medidor) : null;
  const dias = Number.parseInt(form.intervalo_dias, 10);
  const temDias = Number.isInteger(dias) && dias > 0;
  if (temMedidor && form.intervalo_medidor && !(medidor !== null && medidor > 0)) faltas.push("intervalo_medidor");
  if (form.intervalo_dias && !temDias) faltas.push("intervalo_dias");
  if (!(medidor !== null && medidor > 0) && !temDias) faltas.push("intervalo");
  return faltas;
};

/** A mensagem do erro do servidor, com o texto de cada recusa conhecida. */
export const MENSAGEM_DA_RECUSA = Object.freeze({
  get manutencao_indisponivel() { return t("machinery.aManutencaoAindaNaoEstaLiberadaNeste", "A manutenção ainda não está liberada neste servidor."); },
  get conclusao_pelo_concluir() { return t("machinery.paraTerminarAManutencaoAbertaUseConcluir", "Para terminar a manutenção aberta, use \"Concluir\"."); },
  get plano_so_preventiva() { return t("machinery.soAManutencaoPreventivaCumpreUmPlano", "Só a manutenção preventiva cumpre um plano."); },
  get oficina_inativa() { return t("machinery.aOficinaEscolhidaEstaInativa", "A oficina escolhida está inativa."); },
  get responsavel_inativo() { return t("machinery.oResponsavelEscolhidoEstaInativo", "O responsável escolhido está inativo."); },
});
