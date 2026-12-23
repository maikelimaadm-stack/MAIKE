import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import LancField from "@/components/cadastro/base1/LancField";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import B1Select from "@/components/cadastro/base1/B1Select";
import {
  LancLoteAviso,
  LancLoteForm,
  LancLoteGrade,
  LancLoteRodape,
  LL_CTL,
} from "@/components/lotes/LancamentoLoteUi";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getCurrentUser } from "@/services/sessionService";
import {
  carregarPontoAtualizado,
  listarPontosDaEmpresa,
  listarAreasDaEmpresa,
  listarRebanhoParaSuplementacao,
  listarProdutosDaEmpresa,
  listarFormulacoesParaLancamento,
  listarLotesNotaDaEmpresa,
  listarEventosDoPonto,
  ultimoEventoDoPonto,
  registrarLancamentoDoCocho,
  alterarLancamentoDoCocho,
} from "@/services/suplementacaoService";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { updateMapaCachedData, refreshMapaCacheEntry } from "@/services/mapaCacheService";
import { formulacoesDoCocho, normalizeText, obterSaldoProdutoLocal, validarBaixaFIFO } from "./estoqueSuplementacaoUtils";
import { montarCorpoDaSaidaSuplementacao } from "@/services/suplementacaoEstoqueService";
import { idDoAnteriorCitado } from "@/services/lancamentoCochoAguardandoService";
import { formatDecimal } from "./formatters";
import { calcularDiasPeriodo } from "../utils/consumoUtils";
import { produtoSuportaSacos } from "./unidadeConversaoUtils";
import { avisoLotesEmEstoque, canonicoDigitado, conversaoEscolhida, conversoesOferecidas, opcoesDeUnidade, quantidadeEmEstoque, textoDaConversao, unidadeDeEstoqueDoProduto } from "@/lib/unidadeLancamentoRegras";
import { baseDoConsumo, consumoEsperadoPorFormulacao, pesoDeConsumoDoLote, resumoPesoDosLotes } from "./consumoPVUtils";
import { curvaDaProjecaoDePeso } from "@/domain/rebanho/ganhoPelaCurva";
import { listEmpresas } from "@/services/empresaService";
import { hojeNoFuso } from "@/lib/diaCivil";
import { invalidarEstoque } from "@/lib/invalidarEstoque";
import { createPageUrl } from "@/utils";
import { QUERY_FORMULACOES_LANCAMENTO, rotuloDoTipo } from "@/services/formulacaoCadastroService";
import CampoLotes from "@/components/estoque/CampoLotes";
import { ESCOLHA_LOTE_INICIAL, corpoDaEscolha, mensagemDeLoteVencido, pendenciaDoLote } from "@/lib/estoqueLotesRegras";
import { margemDaSugestao, origemDaSugestao, ritmoDoCocho, sugestaoDeQuantidade } from "@/domain/suplementacao/contasDoCocho";
import {
  DESTINO_SOBRA,
  DIAS_VOLTAR_MAX,
  DIAS_VOLTAR_MIN,
  ROTULO_COCHO_PRECISA,
  ROTULO_MOTIVO_DESCARTE,
  avisoAtrasado,
  diasParaVoltarPadrao,
  formulacaoPadraoDoCocho,
  limitarContador,
  linhaDoCocho,
  resumoDaQuantidade,
  situacaoDaData,
  textoOrigemDaSugestao,
  validarPasso1,
} from "@/domain/suplementacao/lancamentoDoisPassos";
import PassoEncontrouCocho, { ContadorDias, PASSO1_INICIAL } from "./PassoEncontrouCocho";
import { useEmpresaDoFormulario } from "@/hooks/useEmpresaDoFormulario";
import { lerDigitado } from "@/domain/numeroPtBR";
import { dataNaTela, decimalNoCampo, juntarData, numeroNaTela } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

/** D-PROD-268 — 409 LANCAMENTO_DESATUALIZADO do comando de lançamento (em português, como referência; na tela sai pelo `t()`). */
export const MENSAGEM_LANCAMENTO_DESATUALIZADO = "O cocho mudou (um lançamento foi excluído ou registrado em outra tela). Confira e salve de novo.";
/**
 * D-PROD-268 — 409 SUPLEMENTACAO_REGISTRO_CANCELADO no reenvio: este lançamento JÁ foi gravado e
 * depois cancelado em outra tela (o estoque já voltou). A operação acabou: a chave é descartada.
 * (Em português, como referência; na tela sai pelo `t()`.)
 */
export const MENSAGEM_LANCAMENTO_JA_CANCELADO = "Este lançamento já tinha sido salvo e foi excluído em outra tela; o estoque já voltou ao depósito. Nada foi gravado agora. Confira o cocho e, se for o caso, lance de novo.";
/** A sugestão de quantidade quando há sugestão (`motivo` null). @typedef {Extract<ReturnType<typeof sugestaoDeQuantidade>, { sugeridoKg: number }>} SugestaoPronta */
/** A recusa do passo 1. @typedef {Extract<import("@/domain/suplementacao/lancamentoDoisPassos").ResultadoPasso1, { ok: false }>} RecusaPasso1 */

/**
 * Lançamento de suplementação no cocho, no desenho do lançamento de manejo do lote (D-PROD-222): quem abre
 * é um `LancLoteDialogo` ("Lançar Suplementação", subtítulo = o cocho); aqui o corpo é o `LancLoteForm`
 * (cada campo num `LancField`, avisos em `LancLoteAviso`, a unidade num seletor ao lado da quantidade) e o
 * `LancLoteRodape` vira o ✕/✓ do cabeçalho — o ✓ é um botão comum: Enter num campo não grava. Enquanto
 * salva, os campos ficam travados, o passo aparece no topo e o ✕ não fecha.
 *
 * D-PROD-439 (fatia 3) — DOIS PASSOS:
 *  1. "o que encontrou" (`PassoEncontrouCocho`, só no lançamento NOVO): a sobra MEDIDA no cocho, o destino
 *     dela (manter, descarte com motivo, devolver ao estoque), há quantos dias acabou (sobra 0) e se o cocho
 *     precisa de limpeza ou conserto. O ✓ é "Continuar": confere (`validarPasso1`) e vai ao passo 2. Nada é
 *     gravado no passo 1.
 *  2. "abastecer": data (padrão hoje na fazenda; sem futuro; sem antes do último abastecimento), formulação
 *     (padrão `formulacaoPadraoDoCocho`), a linha do cocho (`linhaDoCocho`: pastos, animais, ritmo), "Volto ao
 *     cocho em quantos dias?", a SUGESTÃO (fatia 2, só com a data = hoje) com "Usar sugestão", unidade e
 *     quantidade colocada (obrigatória, grava em kg), o "dá para N dias" quando a quantidade difere da
 *     sugerida, observações e o ✓ "Salvar novo ciclo" — o MESMO envio de antes (baixa, operation_id, fila,
 *     409s, edição). Data passada: aviso de lançamento atrasado, sem sugestão e sem "volto em"; com a
 *     quantidade, o que resta hoje (ou desde quando deveria ter voltado).
 *  O evento leva os campos do passo 1 (`sobra_kg` = a sobra que FICA), `dias_ate_voltar` e
 *  `quantidade_sugerida_kg` (só com data = hoje); o fechamento do ciclo anterior recebe a sobra MEDIDA
 *  (`sobraFinal`), sempre medida (`sobraInformada: true`). O passo 2 tem o botão de voltar ao passo 1.
 *  Saíram da tela (continuam na aba Suplementação, para o gestor): o resumo do cocho, "Data fim consumo
 *  anterior", as dicas, o saldo do depósito, o consumo por lote e a sobra herdada — ficam só os avisos que
 *  IMPEDEM (sem formulação, sem saldo, a escolha do lote do produto que controla lote).
 *
 * `cicloCompartilhado` (D-PROD-206): o nível do cocho marcou o ciclo aberto como compartilhado (os mesmos
 * animais com o mesmo produto em outro cocho). O fechamento desse ciclo vai sem farol ("sem referência"):
 * não se rateia o consumo. Sem a prop, o serviço confere pelo cache do mapa.
 *
 * `edicao` (D-PROD-298): corrigir o lançamento feito sem internet que ainda não subiu. O formulário
 * abre preenchido com ele, direto no passo 2 (o passo 1 vem do evento; o lançamento antigo, sem os campos
 * do passo 1, usa a sobra gravada), o "último lançamento" é o de antes dele, o saldo não desconta ele
 * mesmo, e salvar o substitui na fila (mesma posição e mesmo código).
 * @param {{ ponto: any, onSubmit?: any, onCancel: () => void, cicloCompartilhado?: boolean,
 *   edicao?: { operationId: string, payload: any } | null }} props
 */
export default function FormularioLancamentoSuplementacao({ ponto, onCancel, cicloCompartilhado, edicao = null }) {
  const opEmEdicao = edicao?.operationId ?? null;
  const eventoEmEdicao = edicao?.payload?.evento ?? null;
  const empresaSelecionadaId = useEmpresaDoFormulario();
  const parseDateLocal = (value) => {
    if (!value) return null;
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const [ano, mes, dia] = value.split("-").map(Number);
      return new Date(ano, mes - 1, dia);
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  };
  const formatDateBR = (value) => {
    const data = parseDateLocal(value);
    return data ? dataNaTela(data) : "-";
  };
  const queryClient = useQueryClient();
  const [progresso, setProgresso] = useState({ show: false, atual: 0, total: 0, mensagem: "" });
  // D-PROD-439: o passo 1 só no lançamento novo; a edição abre no passo 2 (o passo 1 vem do evento).
  const [passo, setPasso] = useState(eventoEmEdicao ? 2 : 1);
  const [passo1, setPasso1] = useState(() => passo1DoEvento(edicao));
  // O campo da última recusa do passo 1 (fica marcado; a frase vai no toast).
  const [erroPasso1, setErroPasso1] = useState(/** @type {string|null} */ (null));
  // "Volto ao cocho em quantos dias?": null = o padrão do cocho (`diasParaVoltarPadrao`); texto = o que a pessoa mexeu.
  const [diasVoltarTexto, setDiasVoltarTexto] = useState(
    /** @type {string|null} */ (eventoEmEdicao?.dias_ate_voltar != null ? String(eventoEmEdicao.dias_ate_voltar) : null),
  );
  // D-PROD-282 em todas as telas: a escolha do lote da baixa (só produto que controla lote; null = FEFO).
  const [escolhaLote, setEscolhaLote] = useState(/** @type {any} */ (ESCOLHA_LOTE_INICIAL));
  // D-PROD-178: a data PADRÃO é o dia civil da FAZENDA (`Empresa.fuso_horario`),
  // o mesmo que o nível do cocho usa — com o navegador em outro fuso, perto da
  // meia-noite, o lançamento recém-feito não vira "data futura" nem nasce com um
  // dia consumido. Mesmo resumo de empresas do Layout (`['empresas']`). Sem fuso
  // (ou enquanto ele não chega), o relógio do navegador.
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas"],
    queryFn: () => listEmpresas(),
    enabled: !!empresaSelecionadaId,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const fusoFazenda = useMemo(() => {
    const empresa = (Array.isArray(empresas) ? empresas : []).find((e) => String(e?.id) === String(empresaSelecionadaId));
    return typeof empresa?.fuso_horario === "string" && empresa.fuso_horario ? empresa.fuso_horario : null;
  }, [empresas, empresaSelecionadaId]);
  // A data que a pessoa escolheu não é trocada quando o fuso chega.
  const dataLancamentoEditada = useRef(Boolean(eventoEmEdicao));
  // O padrão da fazenda é aplicado UMA vez, quando o fuso chega: com o
  // formulário aberto na virada do dia, a data que a pessoa já viu não muda
  // sozinha (nem o `dias_periodo` do ciclo anterior).
  const padraoDoFusoAplicado = useRef(false);
  // D-PROD-439: a formulação escolhida pela pessoa (ou a do lançamento em edição) não é trocada pelo padrão do cocho.
  const formulacaoEscolhida = useRef(Boolean(eventoEmEdicao?.formulacao_id));
  const [formData, setFormData] = useState(() => {
    const campo = (/** @type {unknown} */ v) => (v === null || v === undefined ? "" : String(v));
    return {
      data_lancamento: eventoEmEdicao?.data_lancamento ? String(eventoEmEdicao.data_lancamento).slice(0, 10) : hojeNoFuso(null),
      // D-PROD-203: a FORMULAÇÃO é obrigatória; o produto que vai ao cocho (e que se baixa) é o dela.
      formulacao_id: campo(eventoEmEdicao?.formulacao_id),
      quantidade_total_kg: campo(eventoEmEdicao?.quantidade_total_kg),
      // D-PROD-310: a unidade da quantidade ('' = kg, a de estoque) e a quantidade nela. O lançamento antigo em sacos
      // (unidade "SACO" e `quantidade_sacos`) abre na unidade SACO.
      unidade_lancamento: eventoEmEdicao?.unidade_lancamento && eventoEmEdicao.unidade_lancamento !== "KG" ? String(eventoEmEdicao.unidade_lancamento) : "",
      quantidade_digitada: campo(eventoEmEdicao?.quantidade_lancamento ?? eventoEmEdicao?.quantidade_sacos),
      observacoes: campo(eventoEmEdicao?.observacoes),
    };
  });

  useEffect(() => {
    if (!fusoFazenda || padraoDoFusoAplicado.current) return;
    padraoDoFusoAplicado.current = true;
    if (dataLancamentoEditada.current) return;
    const hojeFazenda = hojeNoFuso(fusoFazenda);
    setFormData((prev) => (prev.data_lancamento === hojeFazenda ? prev : { ...prev, data_lancamento: hojeFazenda }));
  }, [fusoFazenda]);

  useQuery({ queryKey: ["user-suplementacao-form"], queryFn: () => getCurrentUser() });

  // Busca o ponto SEMPRE do banco para garantir deposito_origem_id e area_vinculada_ids corretos (ignora cache)
  const { data: pontoFresh = null } = useQuery({
    queryKey: ["ponto-fresh-lancamento", ponto?.id],
    queryFn: async () => {
      if (!ponto?.id) return null;
      return (await carregarPontoAtualizado(ponto.id)) || ponto;
    },
    enabled: !!ponto?.id,
    staleTime: 0,
    gcTime: 30 * 1000, // limpa cache após 30s para não reter dados antigos entre aberturas
  });
  // pontoAtivo: prioriza sempre os dados frescos do banco
  const pontoAtivo = pontoFresh ?? ponto;

  const areaIdsVinculados = useMemo(() => {
    const ids = Array.isArray(pontoAtivo?.area_vinculada_ids) ? pontoAtivo.area_vinculada_ids.filter(Boolean) : [];
    return ids.length ? ids : (pontoAtivo?.area_vinculada_id ? [pontoAtivo.area_vinculada_id] : []);
  }, [pontoAtivo]);

  const areaNomesVinculados = useMemo(() => {
    const nomes = Array.isArray(pontoAtivo?.area_vinculada_nomes) ? pontoAtivo.area_vinculada_nomes.filter(Boolean) : [];
    return nomes.length ? nomes : (pontoAtivo?.area_vinculada_nome ? [pontoAtivo.area_vinculada_nome] : []);
  }, [pontoAtivo]);

  const { data: areas = [] } = useQuery({
    queryKey: ["areas-vinculadas-suplementacao", empresaSelecionadaId],
    queryFn: async () => {
      const all = await listarAreasDaEmpresa(empresaSelecionadaId);
      return all.filter((area) => area.ativo !== false);
    },
    enabled: !!empresaSelecionadaId,
  });

  const areaNomesResolvidos = useMemo(() => {
    const nomesPorId = new Map(areas.map((area) => [area.id, area.nome]));
    const nomes = areaIdsVinculados.map((id) => nomesPorId.get(id)).filter(Boolean);
    if (nomes.length > 0) return nomes;
    if (areaNomesVinculados.length > 0) return areaNomesVinculados;
    return ponto?.area_vinculada_nome ? [ponto.area_vinculada_nome] : [];
  }, [areas, areaIdsVinculados, areaNomesVinculados, ponto?.area_vinculada_nome]);

  // D-PROD-201: o rebanho vem da MESMA fonte do mapa — as posições do ledger
  // (cabeças atuais e peso projetado) ou, no legado, os Lotes ativos.
  // D-PROD-439: cada posição já traz o fator do grupo (`fator_consumo`, `fator_consumo_aprendido`), que faz o ritmo.
  const { data: lotes = [], isLoading: loadingLotes } = useQuery({
    queryKey: ["rebanho-area-suplementacao", empresaSelecionadaId, areaIdsVinculados.join("|")],
    queryFn: async () => {
      const ativos = await listarRebanhoParaSuplementacao(empresaSelecionadaId);
      return ativos.filter((lote) => areaIdsVinculados.includes(lote.area_atual_id) && Number(lote.quantidade_cabecas || 0) > 0);
    },
    enabled: !!empresaSelecionadaId && areaIdsVinculados.length > 0,
  });

  // D-PROD-201: uma operação por LANÇAMENTO, não por clique. Salvar de novo
  // depois de uma falha reaproveita o mesmo `operation_id` (o servidor devolve o
  // que já gravou) e a baixa de estoque já feita — nunca baixa duas vezes.
  const operacaoRef = useRef(/** @type {null | { id: string, saida: null | { movimentacao: any, corpo: any, resumo: string }, chaveSaida: string | null }} */ (null));

  const { data: ultimoEvento, isLoading: loadingUltimoEvento } = useQuery({
    queryKey: ["ultimo-evento-ponto", empresaSelecionadaId, ponto?.id, opEmEdicao],
    queryFn: async () => {
      if (!opEmEdicao) return ultimoEventoDoPonto({ empresaId: empresaSelecionadaId, pontoId: ponto?.id });
      // Editando: o "último" é o de ANTES do que está em edição (e o período dele volta a estar aberto,
      // pois quem o fecharia é justamente o lançamento em edição).
      // O anterior é o que o lançamento em edição JÁ cita (não "o mais novo dos outros": com outro
      // lançamento do mesmo cocho na fila depois dele, isso o ligaria ao próprio dependente).
      const citado = idDoAnteriorCitado(edicao?.payload?.evento_anterior_id);
      if (!citado) return null;
      const eventos = await listarEventosDoPonto({ empresaId: empresaSelecionadaId, pontoId: ponto?.id, limit: undefined });
      const anterior = (eventos || []).find((e) => e?.id === citado) || null;
      return anterior && anterior._fechadoPorAguardando === opEmEdicao ? { ...anterior, dias_periodo: null, _fechamentoAguardando: false } : anterior;
    },
    enabled: !!empresaSelecionadaId && !!ponto?.id,
  });

  // D-PROD-203: as formulações ATIVAS da fazenda (rota própria, liberada a quem lança suplementação).
  const { data: formulacoes = [], isLoading: loadingFormulacoes } = useQuery({
    queryKey: [QUERY_FORMULACOES_LANCAMENTO, empresaSelecionadaId],
    queryFn: () => listarFormulacoesParaLancamento(empresaSelecionadaId),
    enabled: !!empresaSelecionadaId,
  });

  // O produto de cada formulação (saldo no depósito, sacos e a baixa) vem do cadastro de Produtos.
  const { data: produtosDaEmpresa = [] } = useQuery({
    queryKey: ["produtos-suplementacao-lancamento", empresaSelecionadaId],
    queryFn: () => listarProdutosDaEmpresa(empresaSelecionadaId),
    enabled: !!empresaSelecionadaId,
  });

  // Usa sempre o pontoFresh (banco) para resolver o depósito, não o cache
  const depositoOrigemId = pontoFresh?.deposito_origem_id || ponto?.deposito_origem_id;
  const depositoOrigemNome = pontoFresh?.deposito_origem_nome || ponto?.deposito_origem_nome;

  const { data: depositoVinculado = null } = useQuery({
    queryKey: ["deposito-vinculado-cocho", ponto?.id, depositoOrigemId, depositoOrigemNome],
    queryFn: async () => {
      const all = await listarPontosDaEmpresa(empresaSelecionadaId);
      return all.find((item) => item.id === depositoOrigemId)
        || all.find((item) => normalizeText(item.nome_ponto) === normalizeText(depositoOrigemNome) && normalizeText(item.categoria_ponto) === "DEPOSITO")
        || null;
    },
    // Só habilita quando pontoFresh já chegou (garante que os dados são do banco)
    enabled: !!(pontoFresh && (depositoOrigemId || depositoOrigemNome)),
  });

  // As camadas da fazenda: as disponíveis fazem o saldo; com as esgotadas, dizem quais produtos têm registro no
  // depósito do cocho (a lista de formulações mostra o produto com saldo zero, D-PROD-531).
  const { data: lotesComRegistro = [] } = useQuery({
    queryKey: ["lotes-nota-suplementacao", empresaSelecionadaId, opEmEdicao, "com-registro"],
    queryFn: async () => {
      // D-PROD-298: editando, o saldo não desconta a baixa do próprio lançamento em edição.
      const all = await listarLotesNotaDaEmpresa(empresaSelecionadaId, { ignorar: opEmEdicao });
      return all.filter((lote) => lote.status === "Disponivel" || lote.status === "Esgotado");
    },
    enabled: !!empresaSelecionadaId,
  });
  const lotesNota = useMemo(() => lotesComRegistro.filter((lote) => lote.status === "Disponivel"), [lotesComRegistro]);

  // D-PROD-439: os últimos abastecimentos do cocho fazem o padrão do "Volto ao cocho em quantos dias?".
  const { data: eventosRecentes = [] } = useQuery({
    queryKey: ["eventos-recentes-ponto", empresaSelecionadaId, ponto?.id],
    queryFn: () => listarEventosDoPonto({ empresaId: empresaSelecionadaId, pontoId: ponto?.id, limit: 12 }),
    enabled: !!empresaSelecionadaId && !!ponto?.id,
  });

  // === CÁLCULOS ===
  const totalCabecas = lotes.reduce((total, lote) => total + (lote.quantidade_cabecas || 0), 0);
  // D-PROD-201: peso projetado de hoje (ou o último peso); lote sem peso fica FORA da média.
  const resumoPeso = useMemo(() => resumoPesoDosLotes(lotes), [lotes]);
  const pesoMedioGeral = resumoPeso.pesoMedio;
  // D-PROD-439: o período anterior fecha na data do novo abastecimento ("Data fim consumo anterior" saiu da tela).
  const closingDateForPreviousPeriod = formData.data_lancamento;

  const formulacaoSelecionada = useMemo(
    () => formulacoes.find((f) => String(f.id) === String(formData.formulacao_id)) || null,
    [formulacoes, formData.formulacao_id],
  );
  /** Produto da formulação: o do cadastro; sem ele (lista ainda carregando), o resumo da formulação. */
  const produtoDaFormulacao = (/** @type {any} */ f) =>
    !f ? null : produtosDaEmpresa.find((p) => String(p.id) === String(f.produto_id)) || { id: f.produto_id, nome_produto: f.produto_nome };
  const produtoSelecionado = useMemo(() => produtoDaFormulacao(formulacaoSelecionada), [formulacaoSelecionada, produtosDaEmpresa]);
  const nomeProduto = produtoSelecionado?.nome_produto || formulacaoSelecionada?.produto_nome || "";

  const suportaSacos = produtoSuportaSacos(produtoSelecionado);
  const pesoPorSaco = Number(produtoSelecionado?.peso_por_saco_kg || 0);
  const tipoConsumo = produtoSelecionado?.tipo_consumo || null;

  // D-PROD-310: as unidades do produto (a de estoque e as conversões ATIVAS com uso em saída, inclusive o SACO).
  const opcoesUnidade = useMemo(() => opcoesDeUnidade(produtoSelecionado, { uso: "venda" }), [produtoSelecionado]);
  const unidadeDigitada = conversaoEscolhida(produtoSelecionado, formData.unidade_lancamento, { uso: "venda" });
  // A quantidade digitada na unidade escolhida, em texto canônico (null ilegível).
  const quantidadeDigitadaCanonica = useMemo(() => {
    if (!unidadeDigitada) return null;
    return canonicoDigitado(formData.quantidade_digitada);
  }, [unidadeDigitada, formData.quantidade_digitada]);

  // Quantidade em kg (sempre convertida): numa conversão, a mesma conta do servidor (o servidor confere).
  const quantidadeKg = useMemo(() => {
    if (unidadeDigitada) return Number(quantidadeEmEstoque(produtoSelecionado, unidadeDigitada, quantidadeDigitadaCanonica, { uso: "venda" }) ?? 0);
    return lerDigitado(formData.quantidade_total_kg) ?? 0;
  }, [unidadeDigitada, quantidadeDigitadaCanonica, formData.quantidade_total_kg, produtoSelecionado]);
  /** O fator do SACO (MULTIPLICA) para o `peso_por_saco_kg` do lançamento, que o histórico antigo lê. */
  const fatorDoSaco = (() => {
    const c = conversoesOferecidas(produtoSelecionado, "venda").find((x) => x.sigla === "SACO" && x.operacao === "MULTIPLICA");
    return c ? Number(c.fator) : null;
  })();

  // D-PROD-439: o passo 1 conferido (as contas e as recusas são do domínio). Inválido → null (o salvar volta ao passo 1).
  const resultadoPasso1 = useMemo(() => validarPasso1(passo1), [passo1]);
  const camposPasso1 = resultadoPasso1.ok ? resultadoPasso1.campos : null;
  /** A sobra MEDIDA (o que o fechamento do ciclo anterior recebe) e a que FICA no cocho (base do ciclo novo). */
  const sobraMedidaKg = camposPasso1?.sobra_medida_kg ?? 0;
  const ficaKg = camposPasso1?.sobra_kg ?? 0;

  // D-PROD-203: consumo esperado por %PV da FORMULAÇÃO, lote a lote (regra da categoria ou o padrão;
  // categoria que não consome entra com 0; lote sem peso usa a média ponderada dos lotes com peso).
  // D-PROD-210: na base G_CAB_DIA a meta é fixa por cabeça (gramas da regra da categoria, senão o padrão), sem
  // peso e sem %PV; o esperado em kg/dia continua em `consumo_esperado_pv_kg` (a taxa que o nível do cocho lê).
  const baseConsumo = baseDoConsumo(formulacaoSelecionada);
  const baseEmGramas = baseConsumo === "G_CAB_DIA";
  const pctPV = baseEmGramas ? 0 : Number(formulacaoSelecionada?.percentual_pv_padrao || 0);
  const consumoPV = useMemo(
    () => consumoEsperadoPorFormulacao({ lotes, formulacao: formulacaoSelecionada }),
    [lotes, formulacaoSelecionada],
  );
  const consumoEsperadoGrupoDiaPV = consumoPV.totalKgDia;
  const consumoDoLote = useMemo(() => new Map(consumoPV.porLote.map((l) => [l.id, l])), [consumoPV]);

  // D-PROD-439: RITMO do cocho = Σ (esperado/dia de cada grupo presente × fator do grupo) — fatia 2.
  const gruposDoRitmo = useMemo(
    () =>
      lotes.map((lote) => ({
        esperadoKgDia: consumoDoLote.get(lote.id)?.esperadoKgDia ?? 0,
        fator: lote.fator_consumo ?? 1,
        fatorAprendido: lote.fator_consumo_aprendido === true,
      })),
    [lotes, consumoDoLote],
  );
  const ritmoKgDia = ritmoDoCocho(gruposDoRitmo);

  // Formulações disponíveis: com depósito vinculado, as cujo produto tem registro nele, mesmo com saldo zero (ou é o
  // produto padrão do cocho), com saldo primeiro. A já escolhida (a do lançamento em edição) continua na lista.
  const nomeDoProdutoDaFormulacao = (/** @type {any} */ f) => produtoDaFormulacao(f)?.nome_produto || f.produto_nome || "";
  const formulacoesDisponiveis = useMemo(
    () =>
      formulacoesDoCocho({
        formulacoes,
        localEstoqueId: depositoVinculado?.local_estoque_id ?? null,
        lotesNota,
        lotesComRegistro,
        produtoPadraoNome: ponto?.produto_padrao ?? null,
        nomeDoProduto: nomeDoProdutoDaFormulacao,
        atualId: formData.formulacao_id || null,
      }),
    [depositoVinculado, formulacoes, produtosDaEmpresa, lotesNota, lotesComRegistro, ponto, formData.formulacao_id],
  );

  const saldoNoDeposito = useMemo(() => {
    if (!depositoVinculado?.local_estoque_id || !produtoSelecionado) return 0;
    return obterSaldoProdutoLocal(lotesNota, produtoSelecionado.id, depositoVinculado.local_estoque_id);
  }, [depositoVinculado, produtoSelecionado, lotesNota]);

  // D-PROD-439: a formulação padrão do cocho — a do último abastecimento → a do produto padrão → a única. Enquanto
  // a pessoa não escolheu, acompanha a lista (que muda quando o depósito e o saldo chegam).
  const formulacaoPadrao = useMemo(
    () =>
      loadingUltimoEvento
        ? ""
        : formulacaoPadraoDoCocho({
            formulacoes: formulacoesDisponiveis,
            ultimoEvento: ultimoEvento ?? null,
            produtoPadraoNome: ponto?.produto_padrao ?? null,
            nomeDoProduto: nomeDoProdutoDaFormulacao,
          }),
    [formulacoesDisponiveis, ultimoEvento, loadingUltimoEvento, ponto?.produto_padrao, produtosDaEmpresa],
  );
  useEffect(() => {
    if (formulacaoEscolhida.current || !formulacaoPadrao) return;
    setFormData((prev) => (prev.formulacao_id === formulacaoPadrao ? prev : { ...prev, formulacao_id: formulacaoPadrao }));
  }, [formulacaoPadrao]);

  // D-PROD-282: trocar o produto ou o depósito volta a escolha do lote para a sugestão (FEFO).
  useEffect(() => {
    setEscolhaLote(ESCOLHA_LOTE_INICIAL);
  }, [produtoSelecionado?.id, depositoVinculado?.local_estoque_id]);

  // D-PROD-310: o produto novo não tem a unidade escolhida → volta para kg (a quantidade digitada fica, em kg).
  useEffect(() => {
    if (!produtoSelecionado || !formData.unidade_lancamento) return;
    // Só com o produto lido do cadastro (antes dele chegar, o resumo da formulação não traz as conversões).
    if (!produtosDaEmpresa.some((p) => String(p.id) === String(produtoSelecionado.id))) return;
    if (!conversaoEscolhida(produtoSelecionado, formData.unidade_lancamento, { uso: "venda" })) {
      setFormData((prev) => ({ ...prev, unidade_lancamento: "", quantidade_total_kg: prev.quantidade_total_kg || prev.quantidade_digitada, quantidade_digitada: "" }));
    }
  }, [produtoSelecionado?.id, opcoesUnidade.length, produtosDaEmpresa.length]);

  /** Trocar a unidade: a quantidade digitada continua no campo (a pessoa confere a conta embaixo). @param {string} escolhido */
  const trocarUnidade = (escolhido) => {
    const valor = conversaoEscolhida(produtoSelecionado, escolhido, { uso: "venda" });
    setFormData((prev) => {
      if (valor === (prev.unidade_lancamento || "")) return prev;
      const digitado = prev.unidade_lancamento ? prev.quantidade_digitada : prev.quantidade_total_kg;
      return valor ? { ...prev, unidade_lancamento: valor, quantidade_digitada: digitado } : { ...prev, unidade_lancamento: "", quantidade_total_kg: digitado, quantidade_digitada: "" };
    });
  };

  // === PASSO 2: data, "volto em", sugestão e o "dá para" (D-PROD-439) ===
  const hojeFazenda = hojeNoFuso(fusoFazenda);
  const situacaoData = situacaoDaData({ data: formData.data_lancamento, hoje: hojeFazenda, ultimaData: ultimoEvento?.data_lancamento ?? null });
  const ehHoje = situacaoData === "hoje";
  const atrasado = situacaoData === "atrasado";
  // Os últimos abastecimentos ATIVOS do cocho (sem os excluídos e sem o próprio lançamento em edição).
  const diasVoltarPadrao = useMemo(
    () =>
      diasParaVoltarPadrao({
        datasAbastecimentos: (Array.isArray(eventosRecentes) ? eventosRecentes : [])
          .filter((e) => e && e.situacao !== "cancelado" && !(opEmEdicao && e._operationId === opEmEdicao))
          .map((e) => String(e.data_lancamento ?? "").slice(0, 10)),
        // O cadastro do cocho não tem prazo de reposição (`dias_alerta_reposicao` é a antecedência do alerta de
        // reposição do nível, não o intervalo entre abastecimentos): sem histórico, o padrão é 7.
        prazoCadastro: null,
      }),
    [eventosRecentes, opEmEdicao],
  );
  const diasVoltarCampo = diasVoltarTexto ?? String(diasVoltarPadrao);
  const diasVoltar = limitarContador(diasVoltarCampo, DIAS_VOLTAR_MIN, DIAS_VOLTAR_MAX);
  /** Peso do saco: o fator da conversão SACO do produto, senão o `peso_por_saco_kg` (sem saco: kg inteiro). */
  const pesoSacoKg = fatorDoSaco ?? (pesoPorSaco > 0 ? pesoPorSaco : null);
  const capacidadeKg = pontoAtivo?.capacidade_cocho_kg ?? ponto?.capacidade_cocho_kg ?? null;
  // A sugestão (fatia 2-C) só com a data = hoje e o passo 1 conferido.
  const sugestao = useMemo(() => {
    if (!ehHoje || !camposPasso1) return null;
    const s = sugestaoDeQuantidade({
      ritmoKgDia,
      dias: diasVoltar,
      ficaKg,
      sobraMedidaKg,
      capacidadeKg,
      pesoSacoKg,
      ehHoje: true,
      origem: origemDaSugestao(gruposDoRitmo),
    });
    return s.motivo === null ? /** @type {SugestaoPronta} */ (s) : null;
  }, [ehHoje, camposPasso1, ritmoKgDia, diasVoltar, ficaKg, sobraMedidaKg, capacidadeKg, pesoSacoKg, gruposDoRitmo]);
  const margem = sugestao ? sugestao.margem : margemDaSugestao({ sobraMedidaKg: camposPasso1 ? sobraMedidaKg : null });
  const quantidadeTexto = unidadeDigitada
    ? `${String(formData.quantidade_digitada ?? "").trim()} ${unidadeDigitada}`
    : `${numeroNaTela(quantidadeKg, { maximumFractionDigits: 4 })} kg`;
  const diferenteDaSugerida = !sugestao || Math.abs(quantidadeKg - sugestao.sugeridoKg) > 1e-4;
  const resumoQuantidade =
    (ehHoje || atrasado) && camposPasso1 && quantidadeKg > 0 && diferenteDaSugerida
      ? resumoDaQuantidade({ data: formData.data_lancamento, hoje: hojeFazenda, ritmoKgDia, ficaKg, quantidadeKg, margem, quantidadeTexto })
      : null;
  const textoResumoQuantidade = resumoQuantidade
    ? [resumoQuantidade.texto, atrasado ? (resumoQuantidade.jaPassou ? resumoQuantidade.textoPassou : resumoQuantidade.textoRestam) : null].filter(Boolean).join(" · ")
    : "";
  // "Pasto 07 + Pasto 08 · 200 animais (120 + 80) · consomem ~62,8 kg/dia": os pastos do cocho com gado.
  const linhaContexto = useMemo(() => {
    const nomesPorId = new Map(areas.map((area) => [area.id, area.nome]));
    const pastos = areaIdsVinculados.map((id, i) => ({
      nome: nomesPorId.get(id) || areaNomesVinculados[i] || "",
      cabecas: lotes.filter((l) => l.area_atual_id === id).reduce((s, l) => s + Number(l.quantidade_cabecas || 0), 0),
    }));
    const comGado = pastos.filter((p) => p.cabecas > 0);
    return linhaDoCocho({ pastos: comGado.length ? comGado : pastos, ritmoKgDia });
  }, [areas, areaIdsVinculados, areaNomesVinculados, lotes, ritmoKgDia]);

  /** "Usar sugestão": a quantidade sugerida (kg) na unidade escolhida. */
  const usarSugestao = () => {
    if (!sugestao) return;
    const texto = quantidadeNaUnidade(produtoSelecionado, unidadeDigitada, sugestao.sugeridoKg);
    if (!texto) return;
    setFormData((prev) => (unidadeDigitada ? { ...prev, quantidade_digitada: texto } : { ...prev, quantidade_total_kg: texto }));
  };

  /** "Continuar" do passo 1: confere e vai ao passo 2; recusado, fica no passo 1. Nada é gravado. */
  const continuar = () => {
    const r = validarPasso1(passo1);
    if (!r.ok) {
      const recusa = /** @type {RecusaPasso1} */ (r);
      setErroPasso1(recusa.campo);
      toast.error(recusa.erro);
      return;
    }
    setErroPasso1(null);
    setPasso(2);
  };
  /** @param {Partial<import("./PassoEncontrouCocho").ValoresPasso1>} patch */
  const mudarPasso1 = (patch) => {
    setErroPasso1(null);
    setPasso1((prev) => ({ ...prev, ...patch }));
  };

  // === SALVAR ===
  const handleSalvar = async () => {
    if (progresso.show) return;

    // D-PROD-439: o passo 1 (a sobra medida e o destino) vai junto; inválido (lançamento antigo em edição sem a
    // sobra medida), volta para ele.
    if (!resultadoPasso1.ok) {
      const recusa = /** @type {RecusaPasso1} */ (resultadoPasso1);
      setErroPasso1(recusa.campo);
      setPasso(1);
      return toast.error(recusa.erro);
    }
    const campos = resultadoPasso1.campos;
    if (!formulacoes.length) return toast.error(t("livestock.naoHaFormulacaoAtivaNestaFazendaCadastre", "Não há formulação ativa nesta fazenda. Cadastre uma em Formulações antes de lançar."));
    if (!formulacaoSelecionada) return toast.error(t("livestock.selecioneAFormulacao", "Selecione a formulação."));
    if (unidadeDigitada && String(formData.quantidade_digitada ?? "").trim() && !quantidadeDigitadaCanonica) return toast.error(t("livestock.quantidadeInvalidaAte4CasasDecimais", "Quantidade inválida (até 4 casas decimais)."));
    if (quantidadeKg <= 0) return toast.error(t("livestock.informeAQuantidadeColocada", "Informe a quantidade colocada."));
    if (totalCabecas <= 0) return toast.error(t("livestock.naoHaCabecasAtivasNasAreasVinculadas", "Não há cabeças ativas nas áreas vinculadas."));
    if (depositoVinculado?.local_estoque_id && !produtosDaEmpresa.some((p) => String(p.id) === String(formulacaoSelecionada.produto_id))) {
      return toast.error(t("livestock.oProdutoDaFormulacaoNaoFoiEncontrado", "O produto da formulação não foi encontrado no cadastro de Produtos."));
    }
    // Com a baixa desta operação já feita (salvar de novo após falha), o saldo lido pode já estar sem ela.
    if (!operacaoRef.current?.saida && depositoVinculado?.local_estoque_id && quantidadeKg > 0 && quantidadeKg > saldoNoDeposito) return toast.error(t("livestock.saldoInsuficienteNoDepositoVinculado", "Saldo insuficiente no depósito vinculado."));
    // D-PROD-282: produto com lote — a soma dos lotes escolhidos e a confirmação do lote vencido, antes de gravar.
    const pendenciaLote = !operacaoRef.current?.saida && depositoVinculado?.local_estoque_id && quantidadeKg > 0
      ? pendenciaDoLote({ produto: produtoSelecionado, ...escolhaLote })
      : "";
    if (pendenciaLote) return toast.error(pendenciaLote);

    if (loadingUltimoEvento) return toast.error(t("livestock.aguardeCarregandoOUltimoLancamentoDesteCocho", "Aguarde: carregando o último lançamento deste cocho."));
    // D-PROD-439: sem data futura (o servidor também recusa, fatia 1).
    if (situacaoData === "futura") return toast.error(t("livestock.aDataDoAbastecimentoNaoPodeSer", "A data do abastecimento não pode ser posterior a hoje na fazenda: só se lança abastecimento já feito."));
    // D-PROD-201: lançamento fora de ordem fechava o período ERRADO (o mais novo, com 1 dia).
    const erroData = erroDeDataDoLancamento({
      dataLancamento: formData.data_lancamento,
      ultimaData: ultimoEvento?.data_lancamento,
    });
    if (erroData) return toast.error(erroData);

    if (ultimoEvento) {
      const saldoFisicoMaximo = (ultimoEvento.quantidade_total_kg || 0) + (ultimoEvento.sobra_kg || 0);
      if (campos.sobra_medida_kg > saldoFisicoMaximo) {
        return toast.error(t("livestock.aSobraInformadaEMaiorQueO", "A sobra informada é maior que o total fisicamente disponível no período anterior."));
      }
    }

    if (!operacaoRef.current) {
      operacaoRef.current = {
        id: opEmEdicao || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `op-${Date.now()}-${Math.random().toString(16).slice(2)}`),
        saida: null,
        chaveSaida: null,
      };
    }
    const operacao = operacaoRef.current;
    let baixaFeitaNestaTentativa = false;
    try {
      const operationId = operacao.id;
      const deveBaixarDeposito = depositoVinculado?.local_estoque_id && produtoSelecionado && quantidadeKg > 0;
      const totalPassos = (deveBaixarDeposito ? 1 : 0) + 1;
      let passoAtual = 0;
      setProgresso({ show: true, atual: 0, total: totalPassos, mensagem: t("livestock.iniciandoLancamento", "Iniciando lançamento...") });

      // D-PROD-296: a baixa vai junto do lançamento, num registro só do motor de sincronização
      // (com internet, na hora; sem internet, sobe depois sem duplicar). Aqui só se monta o corpo.
      let saidaCorpo = null;
      // D-PROD-282 em todas as telas: a escolha manual dos lotes (produto com lote) vai no corpo da baixa.
      const lotesEscolhidos = produtoSelecionado?.controla_lote ? corpoDaEscolha(escolhaLote.lotes) : null;
      const chaveSaidaAtual = deveBaixarDeposito
        ? chaveDaSaida({ produtoId: produtoSelecionado?.id, quantidadeKg, data: formData.data_lancamento, localId: depositoVinculado?.local_estoque_id, lotes: lotesEscolhidos, unidade: unidadeDigitada ? `${unidadeDigitada}:${quantidadeDigitadaCanonica}` : null })
        : null;
      if (operacao.saida && operacao.chaveSaida !== chaveSaidaAtual) {
        // A baixa desta operação JÁ foi feita com outros valores: baixar de novo duplicaria o estoque.
        setProgresso({ show: false, atual: 0, total: 0, mensagem: "" });
        toast.error(t("livestock.aBaixaNoEstoqueDesteLancamentoJa", "A baixa no estoque deste lançamento já foi feita ({{resumo}}). Volte a quantidade, o produto e a data para esses valores e salve de novo para concluir.", { resumo: operacao.saida.resumo }));
        return;
      }
      if (deveBaixarDeposito && operacao.saida) {
        // A MESMA baixa da tentativa anterior (mesmo corpo): o servidor devolve a que já gravou.
        saidaCorpo = operacao.saida.corpo;
        passoAtual += 1;
      } else if (deveBaixarDeposito) {
        // A validação é pura e roda **antes** de qualquer escrita: é ela que
        // produz a frase específica ("Saldo insuficiente neste local.
        // Disponível: …"). O servidor revalida e recusa com código estável.
        const validacao = validarBaixaFIFO({
          lotesNota,
          produto: produtoSelecionado,
          localEstoqueId: depositoVinculado.local_estoque_id,
          quantidade: quantidadeKg,
        });
        if (!validacao.ok) {
          setProgresso({ show: false, atual: 0, total: 0, mensagem: "" });
          toast.error(validacao.mensagem);
          return;
        }

        setProgresso({ show: true, atual: ++passoAtual, total: totalPassos, mensagem: t("livestock.baixandoSaldoDoDeposito", "Baixando saldo do depósito...") });
        saidaCorpo = montarCorpoDaSaidaSuplementacao({
          empresaId: empresaSelecionadaId,
          produto: produtoSelecionado,
          quantidade: quantidadeKg,
          localOrigemId: depositoVinculado.local_estoque_id,
          localOrigemNome: depositoVinculado.local_estoque_nome,
          areaId: areaIdsVinculados[0] || ponto.area_vinculada_id,
          // O movimento guarda o nome em VarChar(255) e a rota recusa (400) texto maior: cocho com
          // muitos pastos impedia o lançamento. O vínculo real é `area_id`/`ponto_suplementacao_id`.
          areaNome: rotuloDeAreasDaSaida(areaNomesResolvidos, ponto.area_vinculada_nome),
          observacoes: `Saída automática para o cocho ${ponto.nome_ponto}${formData.observacoes ? ` - ${formData.observacoes}` : ""}`,
          lotesNota,
          depositoId: depositoVinculado.id,
          pontoSuplementacaoId: ponto.id,
          dataMovimentacao: formData.data_lancamento,
          ...(lotesEscolhidos ? { lotes: lotesEscolhidos } : {}),
          // D-PROD-310: a unidade de conversão e a quantidade nela (o servidor converte pelo cadastro e confere o kg).
          ...(unidadeDigitada && quantidadeDigitadaCanonica ? { unidadeLancamento: unidadeDigitada, quantidadeLancamento: quantidadeDigitadaCanonica } : {}),
        });
      }

      setProgresso({ show: true, atual: ++passoAtual, total: totalPassos, mensagem: t("livestock.criandoEventoDeSuplementacao", "Criando evento de suplementação...") });
      // D-PROD-310: o histórico antigo lê `quantidade_sacos` e `peso_por_saco_kg`; na unidade SACO, eles continuam.
      const quantidadeDigitada = unidadeDigitada && quantidadeDigitadaCanonica ? Number(quantidadeDigitadaCanonica) : null;
      const sacosLancamento = unidadeDigitada === "SACO" ? quantidadeDigitada : null;

      const eventoPayload = {
        empresa_id: empresaSelecionadaId,
        ponto_suplementacao_id: ponto.id,
        ponto_nome: ponto.nome_ponto,
        area_id: areaIdsVinculados[0] || ponto.area_vinculada_id,
        area_nome: areaNomesResolvidos.join(", ") || ponto.area_vinculada_nome,
        area_ids: areaIdsVinculados,
        area_nomes: areaNomesResolvidos,
        data_lancamento: formData.data_lancamento,
        produto: nomeProduto,
        produto_id: formulacaoSelecionada?.produto_id || null,
        // D-PROD-203: a formulação usada (obrigatória desde esta decisão; os lançamentos antigos ficam sem).
        formulacao_id: formulacaoSelecionada?.id || null,
        formulacao_nome: formulacaoSelecionada?.nome || null,
        formulacao_tipo: formulacaoSelecionada?.tipo || null,
        tipo_consumo: tipoConsumo || null,
        quantidade_total_kg: quantidadeKg,
        quantidade_sacos: sacosLancamento,
        peso_por_saco_kg: fatorDoSaco ?? (suportaSacos ? pesoPorSaco : null),
        unidade_lancamento: unidadeDigitada || "KG",
        // D-PROD-310: a quantidade digitada na unidade de conversão (nula em kg).
        quantidade_lancamento: quantidadeDigitada,
        // D-PROD-439: o passo 1 (fatia 1, D-PROD-437) — a sobra medida, o descarte (com o motivo), a devolução,
        // os dias de cocho vazio, o que o cocho precisa e `sobra_kg` = a sobra que FICA no cocho (a base do ciclo novo).
        ...campos,
        // "Volto ao cocho em quantos dias?" e a sugestão mostrada: só com a data = hoje (atrasado não tem).
        dias_ate_voltar: ehHoje ? diasVoltar : null,
        quantidade_sugerida_kg: ehHoje && sugestao ? sugestao.sugeridoKg : null,
        dias_periodo: null,
        consumo_diario_grupo_kg: null,
        total_cabecas_afetadas: totalCabecas,
        peso_medio_lotes_kg: pesoMedioGeral || null,
        // D-PROD-201: cabeças sem peso não entram na média (o esperado usa a média dos com peso).
        cabecas_sem_peso: resumoPeso.cabecasSemPeso,
        peso_total_consumo: totalCabecas,
        consumo_esperado_pv_kg: consumoEsperadoGrupoDiaPV > 0 ? consumoEsperadoGrupoDiaPV : null,
        // %PV padrão da formulação; as exceções por categoria ficam em cada lote (percentual_pv_lote).
        percentual_consumo_pv_usado: pctPV > 0 ? pctPV : null,
        // D-PROD-210: a base do consumo da formulação e, na base G_CAB_DIA, a meta em gramas por cabeça por dia
        // (média ponderada das cabeças que consomem; as exceções por categoria ficam em cada lote, g_cab_dia_lote).
        base_consumo: formulacaoSelecionada ? baseConsumo : null,
        consumo_esperado_g_cab_dia: baseEmGramas && consumoPV.gCabDiaEsperado ? Number(consumoPV.gCabDiaEsperado.toFixed(2)) : null,
        // Cabeças cuja categoria NÃO consome a formulação (fora do consumo esperado; contam em total_cabecas_afetadas).
        cabecas_nao_consomem: consumoPV.cabecasNaoConsomem,
        // movimentacao_estoque_id e custo_unitario_kg: preenchidos com a baixa no envio (D-PROD-296).
        // D-PROD-206: o fechamento do consumo usa o custo REAL da saída (FIFO), a faixa da formulação vigente no
        // lançamento (null = 15%) e o peso vivo de quem consome (base do %PV real e do esperado).
        faixa_tolerancia_percentual: typeof formulacaoSelecionada?.faixa_tolerancia_percentual === "number" ? formulacaoSelecionada.faixa_tolerancia_percentual : null,
        peso_vivo_consumo_kg: pesoVivoDeQuemConsome(consumoPV.porLote),
        observacoes: formData.observacoes || null,
      };

      const lotesPayload = lotes.map((lote) => {
        const doLote = consumoDoLote.get(lote.id);
        // Peso do próprio lote (null sem peso); o esperado do lote sem peso usa a média dos com peso.
        const pesoMedioLote = doLote && !doLote.pesoExtrapolado ? doLote.peso : 0;
        const consumoEsperadoLotePV = doLote ? doLote.esperadoKgDia : null;
        const percentualLote = totalCabecas > 0 ? (lote.quantidade_cabecas || 0) / totalCabecas : 0;

        return {
          empresa_id: empresaSelecionadaId,
          // Etapa 5 (D-PROD-412): o grupo do pasto (pasto × categoria). `lote_id` segue com o mesmo id para o servidor
          // antigo e a fila do aparelho; o servidor guarda só `posicao_id` e as origens do grupo na data.
          posicao_id: lote.posicao_id ?? null,
          lote_id: lote.id,
          lote_nome: lote.nome,
          categoria: lote.categoria,
          // D-PROD-438: o fator do grupo, vindo da posição (nulo = ainda não aprendeu = 1).
          fator_consumo: lote.fator_consumo ?? 1,
          peso_medio_lote_kg: pesoMedioLote || null,
          // D-PROD-203: %PV deste lote (regra da categoria ou o padrão; 0 = não consome) e o esperado dele.
          percentual_pv_lote: doLote && !baseEmGramas ? doLote.percentualPV : null,
          // D-PROD-210: gramas por cabeça por dia deste lote na base G_CAB_DIA (0 = não consome).
          g_cab_dia_lote: doLote && baseEmGramas ? doLote.gCabDia : null,
          consumo_esperado_pv_lote_kg: consumoEsperadoLotePV,
          // D-PROD-212: a curva de ganho do lote (GMD de cada mês, da projeção de peso D-PROD-198) — o fechamento
          // projeta com ela o peso no fim do período (peso médio). Só quando o peso usado é o projetado.
          gmd_mensal_kg: pesoMedioLote > 0 && pesoDeConsumoDoLote(lote).origem === "projetado" ? curvaDaProjecaoDePeso(lote.projecao_peso) : null,
          data_lancamento: formData.data_lancamento,
          produto: nomeProduto,
          cabecas_na_area: lote.quantidade_cabecas,
          peso_consumo_lote: lote.quantidade_cabecas || 0,
          percentual_consumo_lote: percentualLote,
          dias_periodo: null,
          dias_ativos_periodo: null,
          animal_dias_periodo: null,
          consumo_unitario_dia: null,
          consumo_por_cabeca_dia_kg: null,
          consumo_total_lote_periodo_kg: null,
        };
      });

      // D-PROD-296: um registro só (motor de sincronização) com a baixa, o lançamento e o fechamento
      // do período anterior. D-PROD-268: o último lançamento ATIVO que esta tela viu vai junto — o
      // servidor recusa (409 LANCAMENTO_DESATUALIZADO) se o cocho mudou entre a leitura e o envio.
      // D-PROD-439: o fechamento recebe a sobra MEDIDA (descarte e devolução não são consumo), sempre medida.
      /** @type {null | { diasPeriodo: number, sobraInicial: number, sobraFinal: number, sobraInformada: boolean, compartilhado: boolean | undefined, dataFim: string }} */
      let fechamento = null;
      if (ultimoEvento && ultimoEvento.dias_periodo == null) {
        const diasPeriodoCalculado = calcularDiasPeriodo(ultimoEvento.data_lancamento, closingDateForPreviousPeriod);
        if (diasPeriodoCalculado > 0) {
          fechamento = {
            diasPeriodo: diasPeriodoCalculado,
            sobraInicial: ultimoEvento.sobra_kg || 0,
            sobraFinal: campos.sobra_medida_kg,
            sobraInformada: true,
            compartilhado: cicloCompartilhado,
            // A data de fim do período anterior: o "Tentar de novo" refaz o fechamento com ela
            // se o cocho mudar antes de o lançamento subir (D-PROD-296).
            dataFim: closingDateForPreviousPeriod,
          };
        } else {
          toast.warning(t("livestock.datasInconsistentesPeriodoAnteriorNaoFoiFechado", "Datas inconsistentes — período anterior não foi fechado."));
        }
      }
      let resultado;
      try {
        // D-PROD-443: o local do depósito do cocho — palpite da devolução da sobra na visão do estoque sem internet.
        const dadosDoLancamento = { saida: saidaCorpo, evento: eventoPayload, lotes: lotesPayload, eventoAnterior: ultimoEvento ?? null, fechamento, localDepositoId: depositoVinculado?.local_estoque_id ?? null };
        const rotuloDaFila = t("livestock.lancamento2", "Lançamento · {{nome_ponto}}", { nome_ponto: ponto.nome_ponto ?? t("livestock.cocho2", "cocho") });
        resultado = opEmEdicao
          ? await alterarLancamentoDoCocho(opEmEdicao, dadosDoLancamento, { rotulo: rotuloDaFila })
          : await registrarLancamentoDoCocho(dadosDoLancamento, { operationId, rotulo: rotuloDaFila });
      } catch (erroDoLancamento) {
        // A baixa foi gravada e o lançamento não: a próxima tentativa reusa o MESMO corpo da baixa.
        const feita = /** @type {any} */ (erroDoLancamento)?.saidaFeita;
        if (feita && !operacao.saida) {
          operacao.saida = {
            movimentacao: feita,
            corpo: saidaCorpo,
            resumo: t("livestock.kgDeEm", "{{quantidadeKg}} kg de {{nomeProduto}} em {{data_lancamento}}", { quantidadeKg: formatDecimal(quantidadeKg, 2), nomeProduto, data_lancamento: formatDateBR(formData.data_lancamento) }),
          };
          operacao.chaveSaida = chaveSaidaAtual;
          baixaFeitaNestaTentativa = true;
        }
        throw erroDoLancamento;
      }
      const novoEvento = resultado.evento;
      // D-PROD-282: o servidor nunca recusa lote vencido; quando a baixa saiu de um, avisa.
      const alertaVencido = mensagemDeLoteVencido(resultado.avisos);
      if (alertaVencido) toast.warning(alertaVencido);
      if (resultado.fechamento === "falhou") {
        // `toast.warn` não existe no sonner (D-PROD-201): o lançamento JÁ está gravado.
        toast.warning(t("livestock.falhaAoFecharOPeriodoAnteriorMas", "Falha ao fechar o período anterior, mas o lançamento foi salvo."));
      }
      // "Devolver ao estoque" num cocho cujo abastecimento anterior não saiu de depósito: o servidor só registra
      // (`sem_deposito`, D-PROD-443) e a pessoa precisa saber. Sem internet, a mesma conta pelo que o aparelho tem.
      const devolucaoSemDeposito = campos.sobra_devolvida_estoque_kg > 0 && (resultado.aguardandoEnvio
        ? !(ultimoEvento?.movimentacao_estoque_id || ultimoEvento?._baixaAguardando)
        : novoEvento?.devolucao_situacao === "sem_deposito");
      if (devolucaoSemDeposito) toast.warning(t("livestock.aSobraDevolvidaFicouSoNoRegistro", "A sobra devolvida ficou só no registro: nada voltou ao estoque, porque o abastecimento anterior deste cocho não saiu de um depósito."));
      operacaoRef.current = null;

      await updateMapaCachedData('eventosSuplementacao', empresaSelecionadaId, (items) => [novoEvento, ...(items || []).filter((i) => i?.id !== novoEvento?.id)]);
      if (!resultado.aguardandoEnvio) {
        await Promise.all([
          refreshMapaCacheEntry('eventosSuplementacao', empresaSelecionadaId, { force: true }),
          refreshMapaCacheEntry('movimentacaoEstoque', empresaSelecionadaId, { force: true }),
          refreshMapaCacheEntry('estoqueLotes', empresaSelecionadaId, { force: true }),
        ]);
      }

      queryClient.setQueryData(["ultimo-evento-ponto", empresaSelecionadaId, ponto?.id], novoEvento);
      queryClient.setQueryData(["eventos-recentes-ponto", empresaSelecionadaId, ponto?.id], (current = []) => [novoEvento, ...current].slice(0, 12));
      queryClient.invalidateQueries({ predicate: (query) => Array.isArray(query.queryKey) && (["eventos-ponto", "ultimo-evento-ponto", "eventos-recentes-ponto", "lotes-nota-suplementacao", "mapa-eventos-supl", "movimentacoes", "produtos", "suplementacao-ponto", "saldo-deposito", "movimentacoes-deposito-detalhe", "mapa-eventosSuplementacao"].includes(query.queryKey[0]) || (query.queryKey[0] === "mapa-cache" && query.queryKey[1] === "eventosSuplementacao")) });
      if (!resultado.aguardandoEnvio) void invalidarEstoque(queryClient);
      window.dispatchEvent(new CustomEvent("atualizar-mapa"));
      setProgresso({ show: true, atual: totalPassos, total: totalPassos, mensagem: t("livestock.concluido", "Concluído!") });
      toast.success(opEmEdicao ? t("livestock.lancamentoCorrigido", "Lançamento corrigido.") : t("livestock.suplementacaoRegistradaComSucesso", "Suplementação registrada com sucesso."));
      setTimeout(() => {
        setProgresso({ show: false, atual: 0, total: 0, mensagem: "" });
        onCancel();
      }, 400);
    } catch (error) {
      setProgresso({ show: false, atual: 0, total: 0, mensagem: "" });
      // D-PROD-268: o cocho mudou (lançamento cancelado ou registrado em outra tela). Nada foi
      // gravado neste passo; a baixa já feita (operacaoRef) é reaproveitada no reenvio.
      const codigoErro = /** @type {any} */ (error)?.cause?.code;
      if (codigoErro === "SUPLEMENTACAO_REGISTRO_CANCELADO") {
        // O replay da chave desta operação achou o lançamento cancelado: nada a concluir, nem a
        // baixa (já estornada) nem o fechamento do anterior. Uma nova tentativa é outra operação.
        operacaoRef.current = null;
        queryClient.invalidateQueries({ predicate: (query) => Array.isArray(query.queryKey) && ["ultimo-evento-ponto", "eventos-recentes-ponto", "eventos-ponto", "lotes-nota-suplementacao", "saldo-deposito", "movimentacoes", "produtos"].includes(query.queryKey[0]) });
        toast.error(t("livestock.esteLancamentoJaTinhaSidoSalvoE", "Este lançamento já tinha sido salvo e foi excluído em outra tela; o estoque já voltou ao depósito. Nada foi gravado agora. Confira o cocho e, se for o caso, lance de novo."));
        return;
      }
      const desatualizado = codigoErro === "LANCAMENTO_DESATUALIZADO";
      if (desatualizado) {
        queryClient.invalidateQueries({ predicate: (query) => Array.isArray(query.queryKey) && ["ultimo-evento-ponto", "eventos-recentes-ponto", "eventos-ponto"].includes(query.queryKey[0]) });
      }
      const motivo = desatualizado
        ? t("livestock.oCochoMudouUmLancamentoFoiExcluido", "O cocho mudou (um lançamento foi excluído ou registrado em outra tela). Confira e salve de novo.")
        : getApiErrorMessage(error, t("livestock.naoFoiPossivelRegistrarASuplementacao", "Não foi possível registrar a suplementação."));
      toast.error(
        operacao.saida
          ? (baixaFeitaNestaTentativa ? t("livestock.aBaixaNoEstoqueFoiRegistradaClique", "{{motivo}} A baixa no estoque foi registrada: clique em salvar de novo para concluir — o estoque não será baixado outra vez.", { motivo }) : t("livestock.aBaixaNoEstoqueJaEstavaRegistrada", "{{motivo}} A baixa no estoque já estava registrada: clique em salvar de novo para concluir — o estoque não será baixado outra vez.", { motivo }))
          : motivo,
      );
    }
  };

  const botaoHabilitado = totalCabecas > 0 && Boolean(formulacaoSelecionada) && quantidadeKg > 0 && !loadingUltimoEvento;
  const semFormulacao = !!empresaSelecionadaId && !loadingFormulacoes && formulacoes.length === 0;
  const salvando = progresso.show;
  const percentualProgresso = progresso.total ? (progresso.atual / progresso.total) * 100 : 0;

  // O ✓ do cabeçalho (ou o do rodapé, fora do diálogo) é um botão comum que chama o `handleSalvar` (passo 2) ou
  // o `continuar` (passo 1). O <form> não grava sozinho: Enter num campo não envia. O lançamento do cocho baixa o
  // estoque e fecha o período anterior, e não tem estorno pela tela (D-PROD-94a): um Enter para ir ao próximo
  // campo não pode gravar.
  const naoGravaPeloEnter = (/** @type {React.FormEvent} */ e) => e.preventDefault();

  return (
    <LancLoteForm onSubmit={naoGravaPeloEnter} noValidate data-testid="form-lancamento-suplementacao" data-passo={passo}>
      {/* Progresso do salvamento (antes um diálogo por cima): fica no topo enquanto salva. */}
      {salvando ? (
        <div className="sticky top-0 z-10">
          <LancLoteAviso tom="neutro" data-testid="suplementacao-progresso">
            <div className="flex items-center justify-between gap-2">
              <span role="status" aria-live="polite">
                <strong className="font-semibold">{t("livestock.salvando", "Salvando...")}</strong> {progresso.mensagem}
              </span>
              <span className="text-[11px] text-[color:var(--ds-texto-2)]">{progresso.atual}/{progresso.total}</span>
            </div>
            <div
              role="progressbar"
              aria-label={t("livestock.progressoDoSalvamento", "Progresso do salvamento")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(percentualProgresso)}
              className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--ds-superficie-2)]"
            >
              <div className="h-full rounded-full bg-[var(--ds-acento)] transition-all duration-300" style={{ width: `${percentualProgresso}%` }} />
            </div>
          </LancLoteAviso>
        </div>
      ) : null}

      {/* Enquanto salva, nada muda (o diálogo de progresso cobria a tela): os campos ficam travados. */}
      <fieldset disabled={salvando} className="mk-ll m-0 min-w-0 border-0 p-0">
        {semFormulacao ? (
          <LancLoteAviso tom="ambar" role="alert" data-testid="suplementacao-sem-formulacao">
            {tn("livestock.naoHaFormulacaoAtivaNestaFazendaO", "Não há formulação ativa nesta fazenda: o lançamento precisa de uma. Cadastre em{{valor}}", { valor: " " })}
            <a href={createPageUrl("Formulacoes")} className="font-semibold underline">{t("livestock.formulacoes", "Formulações")}</a> {t("livestock.menuManejoOProdutoProntoOuA", "(menu Manejo) o produto pronto ou a batelada e o consumo (% PV ou g/cab/dia).")}
          </LancLoteAviso>
        ) : null}

        {passo === 1 ? (
          <PassoEncontrouCocho valores={passo1} onMudar={mudarPasso1} erroCampo={erroPasso1} />
        ) : (
          <>
            {/* Voltar ao passo 1 (o que encontrou no cocho), com o que foi informado nele. */}
            {/* D-PROD-565 (R16): o voltar do passo é só a seta, à esquerda, sem a palavra "Voltar". */}
            <button type="button" className="mk-ll__opcao mk-ll__opcao--voltar" aria-label={t("livestock.voltarAoPasso1OQueEncontrou", "Voltar ao passo 1: o que encontrou no cocho")} onClick={() => setPasso(1)} data-testid="suplementacao-voltar-passo1">
              <ChevronLeft size={18} aria-hidden className="mk-ll__opcao-seta" />
              <span>{textoDoPasso1(camposPasso1)}</span>
            </button>

            {/* D-PROD-451: o mesmo desenho dos lançamentos de lote — campos em cartões brancos com título. */}
            <Cartao titulo={t("common.abastecimento", "Abastecimento")} testId="suplementacao-cartao-abastecimento">
            <LancField label={t("livestock.dataDoAbastecimento", "Data do abastecimento")} required>
              <B1DatePicker
                aria-label={t("livestock.dataEmQueOSalFoiColocado", "Data em que o sal foi colocado no cocho")}
                value={formData.data_lancamento}
                onChange={(v) => {
                  dataLancamentoEditada.current = true;
                  setFormData((prev) => ({ ...prev, data_lancamento: v }));
                }}
                className={LL_CTL}
              />
            </LancField>
            {atrasado ? (
              <LancLoteAviso tom="ambar" data-testid="suplementacao-atrasado">{avisoAtrasado(formData.data_lancamento)}</LancLoteAviso>
            ) : null}

            <LancField label={t("livestock.formulacao", "Formulação")} required>
              <B1Select
                value={formData.formulacao_id}
                onChange={(e) => {
                  const valor = e.target.value;
                  formulacaoEscolhida.current = true;
                  setFormData((prev) => ({ ...prev, formulacao_id: valor }));
                }}
                disabled={semFormulacao}
                className={LL_CTL}
              >
                {formulacoesDisponiveis.map((f) => (
                  <option key={f.id} value={String(f.id)}>{rotuloDaFormulacao(f, produtoDaFormulacao(f))}</option>
                ))}
              </B1Select>
            </LancField>

            {!loadingLotes && linhaContexto ? (
              <Nota data-testid="suplementacao-linha-cocho">{linhaContexto}</Nota>
            ) : null}

            {ehHoje ? (
              <ContadorDias
                rotulo={t("livestock.voltoAoCochoEmQuantosDias", "Volto ao cocho em quantos dias?")}
                valor={diasVoltarCampo}
                onChange={(v) => setDiasVoltarTexto(v)}
                min={DIAS_VOLTAR_MIN}
                max={DIAS_VOLTAR_MAX}
                testId="suplementacao-dias-voltar"
              />
            ) : null}
            </Cartao>

            <Cartao titulo={t("livestock.quantidade", "Quantidade")} testId="suplementacao-cartao-quantidade">
            {sugestao ? (
              <LancLoteAviso tom="neutro" data-testid="suplementacao-sugestao">
                <div className="flex items-center justify-between gap-2">
                  <span>
                    {t("livestock.sugestao", "Sugestão:")} <strong className="font-semibold">{textoDaSugestao(sugestao)}</strong>
                  </span>
                  <button type="button" className="mk-ll__btn mk-ll__btn--cinza" onClick={usarSugestao}>{t("livestock.usarSugestao", "Usar sugestão")}</button>
                </div>
                <div className="text-[11px] text-[color:var(--ds-texto-2)]" data-testid="suplementacao-sugestao-origem">{textoOrigemDaSugestao(sugestao)}</div>
                {sugestao.aviso ? <div data-testid="suplementacao-sugestao-aviso">{sugestao.aviso}</div> : null}
              </LancLoteAviso>
            ) : null}

            <LancLoteGrade className="items-start">
              {/* D-PROD-310: a unidade ao lado da quantidade (kg e as conversões do cadastro do produto); o estoque é em kg. */}
              {opcoesUnidade.length > 1 ? (
                <LancField label={t("common.unidade", "Unidade")}>
                  <B1Select value={unidadeDigitada || unidadeDeEstoqueDoProduto(produtoSelecionado)} onChange={(e) => trocarUnidade(e.target.value)} className={LL_CTL}>
                    {opcoesUnidade.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </B1Select>
                </LancField>
              ) : null}
              <div className="flex min-w-0 flex-col gap-1">
                {unidadeDigitada ? (
                  <LancField label={t("livestock.quantidadeColocada", "Quantidade colocada")} required>
                    <Input type="text" inputMode="decimal" aria-label={t("livestock.quantidadeColocada", "Quantidade colocada")} value={formData.quantidade_digitada} onChange={(e) => setFormData((prev) => ({ ...prev, quantidade_digitada: e.target.value }))} className={LL_CTL} placeholder="0" data-testid="suplementacao-quantidade-digitada" />
                  </LancField>
                ) : (
                  <LancField label={t("livestock.quantidadeColocada", "Quantidade colocada")} required>
                    <Input type="text" inputMode="decimal" aria-label={t("livestock.quantidadeColocada", "Quantidade colocada")} value={formData.quantidade_total_kg} onChange={(e) => setFormData((prev) => ({ ...prev, quantidade_total_kg: e.target.value }))} className={LL_CTL} placeholder="0,00" data-testid="suplementacao-quantidade-kg" />
                  </LancField>
                )}
                {unidadeDigitada && quantidadeDigitadaCanonica ? (
                  <Nota data-testid="suplementacao-conversao">{textoDaConversao(produtoSelecionado, unidadeDigitada, quantidadeDigitadaCanonica, { uso: "venda" })}</Nota>
                ) : null}
              </div>
            </LancLoteGrade>
            {textoResumoQuantidade ? (
              <Nota data-testid="suplementacao-resumo-quantidade">{textoResumoQuantidade}</Nota>
            ) : null}

            {/* D-PROD-282: produto com lote — sugestão FEFO, escolher e dividir, aviso de vencido. */}
            {depositoVinculado?.local_estoque_id && produtoSelecionado?.controla_lote ? (
              <CampoLotes
                empresaId={empresaSelecionadaId}
                produto={produtoSelecionado}
                localId={depositoVinculado.local_estoque_id}
                quantidade={quantidadeKg}
                lotes={escolhaLote.lotes}
                confirmaVencido={escolhaLote.confirmaVencido}
                loteVencido={escolhaLote.loteVencido}
                erroLote={escolhaLote.erroLote}
                onMudar={(patch) => setEscolhaLote((atual) => ({ ...atual, ...patch }))}
                desabilitado={salvando}
                className=""
                testId="suplementacao-lotes"
              />
            ) : null}
            {depositoVinculado?.local_estoque_id && produtoSelecionado?.controla_lote && unidadeDigitada ? (
              <Nota data-testid="suplementacao-lotes-em-estoque">{avisoLotesEmEstoque(produtoSelecionado)}</Nota>
            ) : null}
            {depositoVinculado?.local_estoque_id && formulacaoSelecionada && produtoSelecionado && saldoNoDeposito <= 0 ? (
              <LancLoteAviso tom="vermelho" data-testid="suplementacao-sem-saldo">{t("livestock.produtoSemSaldoDisponivelNesteDepositoLocal", "Produto sem saldo disponível neste depósito/local de estoque.")}</LancLoteAviso>
            ) : null}
            </Cartao>

            <Cartao>
            <LancField label={t("common.observacoes", "Observações")}>
              <Textarea value={formData.observacoes} onChange={(e) => setFormData((prev) => ({ ...prev, observacoes: e.target.value }))} className={LL_CTL} rows={3} />
            </LancField>
            </Cartao>
          </>
        )}
      </fieldset>

      {/* Dentro do diálogo vira o ✕/✓ do cabeçalho; fora dele, o rodapé Cancelar + ação. Passo 1: "Continuar". */}
      <LancLoteRodape
        onCancelar={() => {
          // Salvando, o ✕ (e o Esc da tela cheia) não fecha: o diálogo de progresso também não deixava.
          if (!salvando) onCancel();
        }}
        cancelarDesabilitado={salvando}
        tipoAcao="button"
        onAcao={() => (passo === 1 ? continuar() : handleSalvar())}
        textoAcao={passo === 1 ? t("livestock.continuar", "Continuar") : t("livestock.salvarNovoCiclo", "Salvar novo ciclo")}
        textoEnviando={t("livestock.registrando2", "Registrando...")}
        enviando={salvando}
        disabled={passo === 1 ? false : !botaoHabilitado}
      />
    </LancLoteForm>
  );
}

/**
 * D-PROD-439 — o passo 1 a partir do lançamento em edição (os campos da fatia 1). O lançamento antigo, sem
 * eles, usa a sobra gravada (`sobra_kg`, que era a medida; "não medida" fica vazia e o passo 1 pede de novo).
 * Lançamento novo → o passo 1 vazio.
 * @param {{ payload?: any } | null} edicao
 * @returns {import("./PassoEncontrouCocho").ValoresPasso1}
 */
function passo1DoEvento(edicao) {
  const ev = edicao?.payload?.evento;
  if (!ev) return { ...PASSO1_INICIAL };
  // A vírgula decimal do campo (o domínio lê pt-BR: "12.5" seria 125).
  const campo = (/** @type {unknown} */ v) => (v === null || v === undefined || v === "" ? "" : decimalNoCampo(v));
  const naoMedida = ev.sobra_medida_kg == null && edicao?.payload?.fechamento?.sobraInformada === false;
  const medida = ev.sobra_medida_kg ?? (naoMedida ? null : ev.sobra_kg);
  const descartada = Number(ev.sobra_descartada_kg || 0);
  const devolvida = Number(ev.sobra_devolvida_estoque_kg || 0);
  const destino = descartada > 0 ? DESTINO_SOBRA.DESCARTE : devolvida > 0 ? DESTINO_SOBRA.DEVOLVER : Number(medida || 0) > 0 ? DESTINO_SOBRA.MANTER : "";
  return {
    sobraKg: campo(medida),
    destino,
    quantidadeDestinoKg: descartada > 0 ? campo(descartada) : devolvida > 0 ? campo(devolvida) : "",
    motivoDescarte: typeof ev.sobra_motivo_descarte === "string" ? ev.sobra_motivo_descarte : "",
    vazioDias: ev.vazio_dias == null ? "0" : String(ev.vazio_dias),
    cochoPrecisa: typeof ev.cocho_precisa === "string" && ev.cocho_precisa ? ev.cocho_precisa : "NADA",
  };
}

/** kg com até 2 casas, vírgula decimal. @param {number} v */
const kgCurto = (v) => numeroNaTela(Number(v || 0), { maximumFractionDigits: 2 });

/**
 * O que foi informado no passo 1, numa linha (o botão de voltar a ele):
 * "Sobra no cocho: 40 kg · Descarte 30 kg (Molhado)", "Sobra no cocho: 0 kg · acabou há 2 dias · Limpar".
 * @param {import("@/domain/suplementacao/lancamentoDoisPassos").CamposPasso1 | null} c
 */
function textoDoPasso1(c) {
  if (!c) return t("livestock.oQueEncontrouNoCocho", "O que encontrou no cocho");
  const partes = [t("livestock.sobraNoCochoKg2", "Sobra no cocho: {{sobra}} kg", { sobra: kgCurto(c.sobra_medida_kg) })];
  if (c.sobra_medida_kg === 0) {
    partes.push(c.vazio_dias ? t("livestock.acabouHaDias", { one: "acabou há {{count}} dia", other: "acabou há {{count}} dias" }, { count: c.vazio_dias }) : t("livestock.acabouHoje", "acabou hoje"));
  } else if (c.sobra_descartada_kg) {
    partes.push(t("livestock.descarteKg", "Descarte {{descarte}} kg{{valor}}", { descarte: kgCurto(c.sobra_descartada_kg), valor: c.sobra_motivo_descarte ? ` (${ROTULO_MOTIVO_DESCARTE[c.sobra_motivo_descarte]})` : "" }));
  } else if (c.sobra_devolvida_estoque_kg) {
    partes.push(t("livestock.devolverAoEstoqueKg", "Devolver ao estoque {{sobra_devolvida_estoque_kg}} kg", { sobra_devolvida_estoque_kg: kgCurto(c.sobra_devolvida_estoque_kg) }));
  } else {
    partes.push(t("livestock.manterNoCocho", "Manter no cocho"));
  }
  if (c.cocho_precisa && c.cocho_precisa !== "NADA") partes.push(ROTULO_COCHO_PRECISA[c.cocho_precisa]);
  return partes.join(" · ");
}

/**
 * "18 sacos (450 kg)" com peso de saco; senão "430 kg".
 * @param {{ sacos: number|null, sugeridoKg: number }} s
 */
const textoDaSugestao = (s) =>
  s.sacos != null ? t("livestock.sacosKg", { one: "{{count}} saco ({{kg}} kg)", other: "{{count}} sacos ({{kg}} kg)" }, { count: s.sacos, kg: kgCurto(s.sugeridoKg) }) : `${kgCurto(s.sugeridoKg)} kg`;

/**
 * D-PROD-439 — a quantidade em kg (a sugestão) na unidade escolhida, no formato do campo (vírgula, até 4 casas,
 * sem separador de milhar). `unidade` '' = kg (a de estoque). Conversão MULTIPLICA: 1 unidade = fator kg;
 * DIVIDE: 1 unidade = 1/fator kg. Sem conversão conhecida ou kg ≤ 0 → ''.
 * @param {any} produto @param {string} unidade @param {number} kg
 * @returns {string}
 */
export function quantidadeNaUnidade(produto, unidade, kg) {
  const k = Number(kg);
  if (!Number.isFinite(k) || !(k > 0)) return "";
  const noCampo = (/** @type {number} */ n) => numeroNaTela(Number(n.toFixed(4)), { maximumFractionDigits: 4, useGrouping: false });
  if (!unidade) return noCampo(k);
  const c = conversoesOferecidas(produto, "venda").find((x) => x.sigla === unidade);
  const fator = Number(c?.fator);
  if (!c || !(fator > 0)) return "";
  return noCampo(c.operacao === "DIVIDE" ? k * fator : k / fator);
}

/**
 * D-PROD-201 — chave dos valores de uma baixa de estoque: mudou a chave depois
 * de a baixa ser feita, salvar de novo NÃO pode baixar outra vez. D-PROD-282: a escolha manual dos lotes entra na
 * chave só quando existe (sem ela, a chave é a de sempre).
 * D-PROD-310: a unidade de conversão (sigla e quantidade digitada) também, só quando existe.
 * @param {{ produtoId?: unknown, quantidadeKg: number, data?: string, localId?: unknown, lotes?: Array<{ estoque_lote_nota_id: string, quantidade: string }>|null, unidade?: string|null }} p
 */
export function chaveDaSaida({ produtoId, quantidadeKg, data, localId, lotes, unidade = null }) {
  const base = [String(produtoId ?? ""), Number(quantidadeKg || 0).toFixed(4), String(data ?? ""), String(localId ?? "")];
  if (Array.isArray(lotes) && lotes.length) base.push(lotes.map((l) => `${l.estoque_lote_nota_id}:${l.quantidade}`).join(","));
  if (unidade) base.push(`u=${unidade}`);
  return base.join("|");
}

/** Tamanho máximo de `area_nome` no comando de saída de estoque (VarChar(255) no movimento). */
export const MAX_ROTULO_AREAS_SAIDA = 255;

/**
 * Rótulo das áreas do cocho para a saída de estoque, cabendo em `max` caracteres: todos os nomes
 * quando cabem; senão os primeiros e "+N" ("PASTO A, PASTO B +10"); em último caso, o texto cortado
 * com "…". Sem nomes, o `fallback` (também limitado). Nada → null.
 * @param {unknown[]} nomes
 * @param {unknown} [fallback]
 * @param {number} [max]
 * @returns {string | null}
 */
export function rotuloDeAreasDaSaida(nomes, fallback, max = MAX_ROTULO_AREAS_SAIDA) {
  const lista = (Array.isArray(nomes) ? nomes : []).map((n) => String(n ?? "").trim()).filter(Boolean);
  const cortar = (/** @type {string} */ t) => (t.length <= max ? t : `${t.slice(0, Math.max(0, max - 1))}…`);
  if (!lista.length) {
    const reserva = String(fallback ?? "").trim();
    return reserva ? cortar(reserva) : null;
  }
  const completo = lista.join(", ");
  if (completo.length <= max) return completo;
  for (let k = lista.length - 1; k >= 1; k -= 1) {
    const rotulo = `${lista.slice(0, k).join(", ")} +${lista.length - k}`;
    if (rotulo.length <= max) return rotulo;
  }
  return cortar(completo);
}

/**
 * D-PROD-206 — R$/kg da saída de estoque (FIFO) do lançamento: `valor_unitario` do movimento; sem saída
 * (cocho sem depósito) ou valor inválido → null ("sem custo").
 * @param {any} movimento
 */
export const custoUnitarioDaSaida = (movimento) => {
  const v = movimento?.valor_unitario;
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/**
 * D-PROD-206 — peso vivo (kg) de quem CONSOME a formulação: Σ cabeças × peso de cada lote que consome
 * (o lote sem peso entra com a média dos com peso, como no esperado). Sem peso nenhum → null.
 * @param {Array<{ cabecas: number, peso: number, consome: boolean }>} porLote
 */
export const pesoVivoDeQuemConsome = (porLote) => {
  const total = (porLote || []).reduce((soma, l) => soma + (l?.consome && l.peso > 0 ? l.cabecas * l.peso : 0), 0);
  return total > 0 ? Number(total.toFixed(2)) : null;
};

const diaDe = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
const brDe = (dia) => juntarData(dia.slice(8, 10), dia.slice(5, 7), dia.slice(0, 4));

/**
 * D-PROD-201 — datas do lançamento. O abastecimento não pode ser ANTERIOR ao
 * último deste cocho (fecharia o período errado), e o fim do consumo anterior,
 * quando informado, fica entre o último abastecimento e o novo. Mesmo dia é
 * aceito. `null` = ok; senão a mensagem para a tela.
 * @param {{ dataLancamento?: string, dataFimAnterior?: string, ultimaData?: string }} p
 */
export function erroDeDataDoLancamento({ dataLancamento, dataFimAnterior, ultimaData }) {
  const nova = diaDe(dataLancamento);
  if (!nova) return t("livestock.informeADataDoAbastecimento", "Informe a data do abastecimento.");
  const ultima = diaDe(ultimaData);
  if (ultima && nova < ultima) {
    return t("livestock.aDataDoAbastecimentoEAnteriorAo", "A data do abastecimento ({{nova}}) é anterior ao último abastecimento deste cocho ({{ultima}}). Lançamentos fora de ordem não são aceitos.", { nova: brDe(nova), ultima: brDe(ultima) });
  }
  const fim = diaDe(dataFimAnterior);
  if (fim && ultima && fim < ultima) {
    return t("livestock.oFimDoConsumoAnteriorNaoPode2", "O fim do consumo anterior ({{fim}}) não pode ser antes do último abastecimento ({{ultima}}).", { fim: brDe(fim), ultima: brDe(ultima) });
  }
  if (fim && fim > nova) {
    return t("livestock.oFimDoConsumoAnteriorNaoPode", "O fim do consumo anterior ({{fim}}) não pode ser depois do novo abastecimento ({{nova}}).", { fim: brDe(fim), nova: brDe(nova) });
  }
  return null;
}

/**
 * Texto da formulação na lista: nome • tipo (meta de consumo) • saco do produto — o mesmo de antes.
 * @param {any} f formulação
 * @param {any} produto produto da formulação (cadastro de Produtos)
 */
const rotuloDaFormulacao = (f, produto) =>
  `${f.nome} • ${rotuloDoTipo(f.tipo)}${
    f.base_consumo === "G_CAB_DIA"
      ? ` (${formatDecimal(Number(f.consumo_objetivo_g_cab_dia || 0), 0, true)} g/cab/dia)`
      : ` (${formatDecimal(Number(f.percentual_pv_padrao || 0), 3)}% PV)`
  }${produto?.unidade_principal_estoque === "SACO" ? ` • Saco ${produto.peso_por_saco_kg}kg` : ""}`;

