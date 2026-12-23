import { MOTIVO_EXCLUSAO_MAPA } from "@/domain/mapa/motivoExclusaoMapa";
import React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button as ButtonUi } from "@/components/ui/button";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { getCurrentUser, carregarPermissaoEfetiva } from "@/services/sessionService";
import { podeCancelarLancamentosEstoque } from "@/lib/mapaGeralPermissions";
import { cancelarLancamentoCocho, cancelarLancamentoCochoSemInternet, consultarElegibilidadeCancelamentoCocho } from "@/services/suplementacaoCancelamentoService";
import { refreshMapaCacheEntry, updateMapaCachedData } from "@/services/mapaCacheService";
import { CANCELAMENTO_COCHO_HABILITADO } from "@/domain/estornos/politicaEstorno";
import { invalidarCachesDoMapa } from "@/components/mapa/invalidarCachesMapa";
import { invalidarEstoque } from "@/lib/invalidarEstoque";
import { confirmar as pedirConfirmacao } from "@/lib/maikeConfirmar";
import { mensagemRecalculoDaExclusao } from "@/lib/gestaoErros";
import PreviaRecalculoExclusao from "@/components/estoque/PreviaRecalculoExclusao";
import BotaoVoltar from "@/components/common/BotaoVoltar";
import { dinheiroNaTela, numeroNaTela } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

// Componentes de `ui/*` são forwardRef sem tipos de props: o checkJs não enxerga `children`.
/** @type {React.ComponentType<any>} */ const Button = ButtonUi;

/**
 * Excluir lançamento do cocho — D-PROD-268 (o comando do servidor é o cancelamento com estorno
 * exato; na tela o usuário só vê EXCLUSÃO: botão, diálogo, avisos e recusas falam "excluir").
 *
 * Um comando do servidor faz tudo numa transação: devolve ao depósito a baixa EXATA do
 * lançamento (pelo motor do estoque), cancela o evento e o rateio dele (somem dos históricos do
 * cocho, do pasto e do lote; ficam na auditoria e, no depósito, como saída estornada + entrada de
 * estorno) e reabre o período anterior quando o servidor prova que foi este lançamento que o
 * fechou. Nada é desfeito no navegador.
 *
 * Quem vê: administrador real, `is_admin` ou a chave `cancelar_lancamentos_estoque` do Mapa Geral
 * (o servidor relê a regra no GET e no POST). Só online (nunca na fila offline). A elegibilidade
 * (ensaio no servidor, nada gravado) é consultada antes de habilitar; o motivo é obrigatório; a
 * `operation_id` nasce ao abrir e fica guardada enquanto o resultado for desconhecido (rede, 5xx,
 * timeout): "tentar de novo" reenvia a MESMA operação, que nunca estorna duas vezes.
 */

/** Frase em linguagem de campo para cada `reason` do servidor (nada foi alterado). */
export const MENSAGENS_REASON = Object.freeze({
  get lancamento_posterior() { return t("livestock.haUmLancamentoMaisNovoNesteCocho", "Há um lançamento mais novo neste cocho. Exclua primeiro o mais recente. Nada foi alterado."); },
  get periodo_fechado() { return t("livestock.oPeriodoDesteLancamentoJaFoiFechado", "O período deste lançamento já foi fechado (o gado saiu ou o consumo foi fechado): o consumo virou fato. Para corrigir, faça um ajuste de estoque no depósito. Nada foi alterado."); },
  get gado_movimentado() { return t("livestock.oGadoDasAreasDesteCochoFoi", "O gado das áreas deste cocho foi movimentado depois do lançamento. Desfaça a movimentação antes ou corrija por ajuste de estoque. Nada foi alterado."); },
  get sem_recibo() { return t("livestock.esteLancamentoNaoFoiFeitoPeloLancamento", "Este lançamento não foi feito pelo lançamento do cocho (é antigo ou automático) e não pode ser excluído. Para corrigir, faça um ajuste de estoque no depósito. Nada foi alterado."); },
  get rateio_divergente() { return t("livestock.oRateioDesteLancamentoEntreOsLotes", "O rateio deste lançamento entre os lotes foi alterado fora do lançamento. Para corrigir, faça um ajuste de estoque no depósito. Nada foi alterado."); },
  get saida_nao_comprovada() { return t("livestock.naoHaProvaDeQualBaixaDo", "Não há prova de qual baixa do depósito é deste lançamento. Para corrigir, faça um ajuste de estoque no depósito. Nada foi alterado."); },
  get saida_sem_fatias() { return t("livestock.aBaixaDoDepositoEAnteriorAo", "A baixa do depósito é anterior ao controle por nota e não pode ser devolvida com exatidão. Para corrigir, faça um ajuste de estoque no depósito. Nada foi alterado."); },
  get movimento_posterior_no_deposito() { return t("livestock.oDepositoTeveOutroMovimentoDesteProduto", "O depósito teve outro movimento deste produto depois do lançamento (outro cocho, compra ou transferência). Exclua primeiro o mais recente. Nada foi alterado."); },
  get periodo_anterior_nao_comprovado() { return t("livestock.naoHaProvaDeQueEsteLancamento", "Não há prova de que este lançamento fechou o período anterior do cocho; ele não pode ser reaberto com segurança. Nada foi alterado."); },
  get periodo_anterior_alterado() { return t("livestock.oPeriodoAnteriorDoCochoFoiAlterado", "O período anterior do cocho foi alterado depois do fechamento; ele não pode ser reaberto com segurança. Nada foi alterado."); },
  get lote_periodo_anterior_nao_comprovado() { return t("livestock.umLoteDoPeriodoAnteriorFoiFechado", "Um lote do período anterior foi fechado sem prova deste lançamento; o período não pode ser reaberto com segurança. Nada foi alterado."); },
  get movimento_estornado() { return t("livestock.aBaixaDoDepositoDesteLancamentoJa", "A baixa do depósito deste lançamento já foi devolvida ao depósito. Nada foi alterado."); },
  get lote_indisponivel_para_devolucao() { return t("livestock.umaNotaQueForneceuEsteProdutoNao", "Uma nota que forneceu este produto não está mais disponível para receber a devolução. Nada foi alterado."); },
  get devolucao_excede_entrada() { return t("livestock.aDevolucaoPassariaDoQueEntrouNa", "A devolução passaria do que entrou na nota. Nada foi alterado."); },
  get fatias_inconsistentes() { return t("livestock.osRegistrosDaBaixaNoDepositoEstao", "Os registros da baixa no depósito estão inconsistentes. Nada foi alterado."); },
  get vinculo_divergente() { return t("livestock.aBaixaDoDepositoNaoCorrespondeA", "A baixa do depósito não corresponde a este lançamento. Nada foi alterado."); },
  get camada_divergente() { return t("livestock.umaNotaMudouDeProdutoDepositoOu", "Uma nota mudou de produto, depósito ou custo depois da baixa. Nada foi alterado."); },
  get estoque_excede_limite() { return t("livestock.aDevolucaoPassariaDoLimiteDeEstoque", "A devolução passaria do limite de estoque do produto. Nada foi alterado."); },
});

/** Recusas estáveis por código (sem `reason`). */
export const MENSAGENS_CODIGO = Object.freeze({
  get CANCELAMENTO_JA_REALIZADO() { return t("livestock.esteLancamentoJaFoiExcluido", "Este lançamento já foi excluído."); },
  get SUPLEMENTACAOEVENTO_NOT_FOUND() { return t("livestock.esteLancamentoNaoExisteMais", "Este lançamento não existe mais."); },
  get ACAO_NAO_PERMITIDA() { return t("livestock.voceNaoTemPermissaoParaExcluirLancamentos", "Você não tem permissão para excluir lançamentos."); },
  get EMPRESA_NOT_FOUND() { return t("livestock.fazendaNaoEncontradaNadaFoiAlterado", "Fazenda não encontrada. Nada foi alterado."); },
  get REQUEST_VALIDATION_FAILED() { return t("livestock.informeOMotivoDe3A500", "Informe o motivo (de 3 a 500 caracteres). Nada foi alterado."); },
  get IDEMPOTENCY_CONFLICT() { return t("livestock.estaExclusaoJaFoiEnviadaComOutro", "Esta exclusão já foi enviada com outro motivo. Feche e abra de novo para recomeçar."); },
  get CONCURRENCY_CONFLICT() { return t("livestock.outraOperacaoAlteravaEsteCochoAoMesmo", "Outra operação alterava este cocho ao mesmo tempo. Tente de novo. Nada foi alterado."); },
  get ESTOQUE_LOCAL_INVALIDO() { return t("livestock.oDepositoDesteLancamentoNaoFoiEncontrado", "O depósito deste lançamento não foi encontrado. Nada foi alterado."); },
  // D-PROD-273 (fatia 4): recusas do recálculo do que veio depois (a frase com o motivo vem de `mensagemRecalculoDaExclusao`).
  get ESTOQUE_EXCLUSAO_RECALCULO_INVIAVEL() { return t("livestock.aExclusaoComRecalculoNaoESegura", "A exclusão com recálculo não é segura para este lançamento. Nada foi alterado."); },
  get ESTOQUE_EXCLUSAO_SALDO_NEGATIVO() { return t("livestock.semEsteLancamentoOSaldoDoDeposito", "Sem este lançamento o saldo do depósito ficaria negativo. Nada foi alterado."); },
  // D-PROD-314: há registro depois no depósito (a frase com qual excluir antes vem de `mensagemRecalculoDaExclusao`).
  get ESTOQUE_EXCLUSAO_REGISTRO_POSTERIOR() { return t("livestock.haRegistroLancadoDepoisDesteNoDeposito", "Há registro lançado depois deste no depósito. Exclua primeiro o mais recente. Nada foi alterado."); },
  get ESTOQUE_RECALCULO_VOLUME_EXCEDIDO() { return t("livestock.haMovimentosDemaisDesteProdutoDepoisDeste", "Há movimentos demais deste produto depois deste lançamento para recalcular de uma vez. Nada foi alterado."); },
});

/**
 * Mensagem em português da recusa do servidor.
 * @param {string|null|undefined} codigo @param {string|null|undefined} reason @param {Record<string, any>} [details]
 */
export const mensagemDoCancelamento = (codigo, reason, details = {}) => {
  const recalculo = mensagemRecalculoDaExclusao(codigo ?? null, reason ?? null, details ?? {});
  if (recalculo) return recalculo;
  if (codigo === "SUPLEMENTACAO_CANCELAMENTO_BLOQUEADO") return (reason && MENSAGENS_REASON[reason]) || t("livestock.oLancamentoNaoPodeSerExcluidoCom", "O lançamento não pode ser excluído com segurança agora. Nada foi alterado.");
  return (codigo && MENSAGENS_CODIGO[codigo]) || t("livestock.naoFoiPossivelExcluirNadaFoiAlterado", "Não foi possível excluir. Nada foi alterado.");
};

/** Código e `reason` do corpo de erro do servidor (preservado no `cause` do ApiError). @param {any} erro */
const doServidor = (erro) => ({
  codigo: typeof erro?.cause?.code === "string" ? erro.cause.code : null,
  reason: typeof erro?.cause?.reason === "string" ? erro.cause.reason : typeof erro?.cause?.details?.reason === "string" ? erro.cause.details.reason : null,
  details: erro?.cause?.details && typeof erro.cause.details === "object" ? erro.cause.details : {},
});

/** Recusa definitiva: o servidor respondeu e nada foi gravado. O resto é resultado desconhecido. @param {string|null} codigo */
const ehRecusaDefinitiva = (codigo) => !!codigo && (codigo === "SUPLEMENTACAO_CANCELAMENTO_BLOQUEADO" || codigo in MENSAGENS_CODIGO);

/** 403 da guarda da rota (permissão revogada depois que a tela leu a efetiva). @param {unknown} erro */
const ehRecusaDePermissao = (erro) => ["ACAO_NAO_PERMITIDA", "TENANT_ADMIN_REQUIRED"].includes(/** @type {string} */ (doServidor(erro).codigo));

const novaChave = () =>
  `cancelar-cocho-${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;

/** Escopo por tenant + usuário (a pendência de um usuário nunca aparece na sessão de outro). @param {any} usuario */
const escopoDoUsuario = (usuario) => `${usuario?.cliente_id ?? "-"}:${usuario?.id ?? usuario?.usuario_id ?? "-"}`;

const estaOnline = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false);

/** Operação pendente (chave + motivo) por usuário e lançamento: sobrevive a fechar e recarregar. */
const chavePendente = (escopo, id) => `maike_cancelamento_cocho_pendente:${escopo}:${id}`;
/** @param {string} escopo @param {string} id */
export const lerPendenteCocho = (escopo, id) => {
  try {
    const bruto = window.localStorage.getItem(chavePendente(escopo, id));
    const dados = bruto ? JSON.parse(bruto) : null;
    return dados && typeof dados.operation_id === "string" && typeof dados.motivo === "string" ? dados : null;
  } catch {
    return null;
  }
};
const gravarPendente = (escopo, id, dados) => {
  try {
    window.localStorage.setItem(chavePendente(escopo, id), JSON.stringify({ ...dados, em: new Date().toISOString() }));
  } catch {
    /* sem storage: a chave fica só na memória do diálogo */
  }
};
const limparPendente = (escopo, id) => {
  try {
    window.localStorage.removeItem(chavePendente(escopo, id));
  } catch {
    /* idem */
  }
};

const kg = (v) => `${numeroNaTela(Number(v ?? 0), { maximumFractionDigits: 2 })} kg`;
const reais = (v) => dinheiroNaTela(Number(v ?? 0));
const diaBR = (d) => String(d ?? "").slice(0, 10).split("-").reverse().join("/");

/** Linhas do que a exclusão faz (vindas do ensaio do servidor). @param {any} efeitos */
export const descreverEfeitos = (efeitos) => {
  const linhas = [];
  if (efeitos?.estorno) {
    linhas.push((efeitos.estorno.produto_nome ? t("livestock.devolveDeAo", "Devolve {{quantidade}} de {{produto_nome}} ao {{local_nome}} ({{valor_total}}).", { quantidade: kg(efeitos.estorno.quantidade), produto_nome: efeitos.estorno.produto_nome, local_nome: efeitos.estorno.local_nome || t("livestock.deposito", "depósito"), valor_total: reais(efeitos.estorno.valor_total) }) : t("livestock.devolveAo", "Devolve {{quantidade}} ao {{local_nome}} ({{valor_total}}).", { quantidade: kg(efeitos.estorno.quantidade), local_nome: efeitos.estorno.local_nome || t("livestock.deposito", "depósito"), valor_total: reais(efeitos.estorno.valor_total) })));
  } else {
    linhas.push(t("livestock.naoMexeNoEstoqueOLancamentoNao", "Não mexe no estoque (o lançamento não baixou do depósito)."));
  }
  if (efeitos?.periodo_reaberto) {
    linhas.push(t("livestock.reabreOPeriodoDeComSobraInicial", "Reabre o período de {{data_lancamento}} com sobra inicial de {{sobra_inicial_restaurada_kg}}.", { data_lancamento: diaBR(efeitos.periodo_reaberto.data_lancamento), sobra_inicial_restaurada_kg: kg(efeitos.periodo_reaberto.sobra_inicial_restaurada_kg) }));
  }
  const n = Number(efeitos?.lotes_a_cancelar ?? 0);
  if (n > 0) linhas.push(t("livestock.tiraOLancamentoDoRateioDeLotes", { one: "Tira o lançamento do rateio de {{count}} lote.", other: "Tira o lançamento do rateio de {{count}} lotes." }, { count: n }));
  // D-PROD-273 (fatia 4): o que veio depois no depósito tem o custo médio recalculado (outros cochos, saídas, vendas…).
  const m = Number(efeitos?.recalculo?.movimentos ?? 0);
  const d = Number(efeitos?.recalculo?.dependentes ?? 0);
  if (m > 0) linhas.push(t("livestock.recalculaOCustoDeMovimentoLancadoDepois", "Recalcula o custo de {{m}} movimento{{valor}} lançado{{valor}} depois no depósito{{valor2}}.", { m, valor: m === 1 ? "" : "s", valor2: d > 0 ? t("livestock.eDeRegistrosQueUsamEsseCusto", { one: " e de {{count}} registro que usa esse custo", other: " e de {{count}} registros que usam esse custo" }, { count: d }) : "" }));
  return linhas;
};

/** Limpa as cópias do aparelho e relê do servidor o que o cancelamento mudou. */
const recarregar = async (queryClient, evento) => {
  const empresaId = evento.empresa_id;
  const semEste = (items) => (Array.isArray(items) ? items : []).filter((item) => item?.id !== evento.id);
  await updateMapaCachedData("eventosSuplementacao", empresaId, semEste).catch(() => {});
  await Promise.all(
    ["eventosSuplementacao", "suplementacaoLote", "movimentacaoEstoque", "estoqueLotes", "produtos"].map((chave) =>
      refreshMapaCacheEntry(chave, empresaId, { force: true }).catch(() => null)
    )
  );
  await invalidarCachesDoMapa(queryClient, [
    "suplementacao-ponto", "eventos-ponto", "ultimo-evento-ponto", "eventos-recentes-ponto", "mapa-eventos-supl", "mapa-pontos-supl",
    "lotes-nota-suplementacao", "movimentacoes", "produtos", "saldo-deposito", "movimentacoes-deposito-detalhe", "mapa-eventosSuplementacao",
    "historico-movimentacoes", "elegibilidade-cancelamento-cocho", "estoqueLotes",
  ]);
  void invalidarEstoque(queryClient);
  window.dispatchEvent(new CustomEvent("atualizar-mapa"));
};

/**
 * D-PROD-268 — o usuário atual pode cancelar lançamento de cocho? (admin real, `is_admin` ou a chave
 * `cancelar_lancamentos_estoque`; a MESMA permissão efetiva e chave de cache do Mapa Geral). Só
 * interface: o servidor reautoriza no GET e no POST. Falha ao ler = não (a ação não aparece).
 * @returns {{ usuario: any, autorizado: boolean }}
 */
export function usePermissaoCancelarCocho() {
  const { data: usuario } = useQuery({ queryKey: ["usuario-atual-exclusao"], queryFn: () => getCurrentUser(), staleTime: 60_000 });
  const admin = usuario?.administrador_fazenda === true;
  const login = usuario?.login || usuario?.email || null;
  // A MESMA consulta (e chave) da permissão efetiva do Mapa Geral.
  const { data: permissaoEfetiva = null } = useQuery({
    queryKey: ["permissao-efetiva", login, admin],
    // Falha ao ler a permissão = sem permissão (fail-closed: a ação não aparece).
    queryFn: async () => {
      try {
        return await carregarPermissaoEfetiva(usuario);
      } catch {
        return null;
      }
    },
    enabled: Boolean(login) && !admin,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  const autorizado = podeCancelarLancamentosEstoque(usuario, permissaoEfetiva);
  return { usuario, autorizado };
}

/**
 * @param {{ evento: any, onCancelado?: () => void, rotulo?: string }} props
 */
export default function CancelarLancamentoCocho({ evento, onCancelado, rotulo = t("livestock.excluirLancamento", "Excluir lançamento") }) {
  const queryClient = useQueryClient();
  const [aberto, setAberto] = React.useState(false);
  const [motivo, setMotivo] = React.useState(MOTIVO_EXCLUSAO_MAPA);
  const [enviando, setEnviando] = React.useState(false);
  const [desconhecido, setDesconhecido] = React.useState(false);
  const [recusa, setRecusa] = React.useState(/** @type {string|null} */ (null));
  const [online, setOnline] = React.useState(estaOnline());
  const [cancelado, setCancelado] = React.useState(false);
  const chaveRef = React.useRef(/** @type {string|null} */ (null));

  React.useEffect(() => {
    const atualizar = () => setOnline(estaOnline());
    window.addEventListener("online", atualizar);
    window.addEventListener("offline", atualizar);
    return () => {
      window.removeEventListener("online", atualizar);
      window.removeEventListener("offline", atualizar);
    };
  }, []);

  const { usuario, autorizado } = usePermissaoCancelarCocho();
  const escopo = escopoDoUsuario(usuario);
  // D-PROD-296: o lançamento feito sem internet que ainda não subiu não existe no servidor —
  // não há o que excluir lá (o "Excluir" da fila vem na próxima etapa).
  const suportado = CANCELAMENTO_COCHO_HABILITADO && !!evento?.id && !!evento?.empresa_id && evento?.situacao !== "cancelado" && !evento?._aguardandoEnvio;

  const elegibilidade = useQuery({
    queryKey: ["elegibilidade-cancelamento-cocho", usuario?.cliente_id ?? null, usuario?.id ?? null, evento?.empresa_id ?? null, evento?.id],
    // Só o lançamento mais recente de cada cocho monta esta ação: poucas consultas por tela.
    queryFn: ({ signal }) => consultarElegibilidadeCancelamentoCocho({ evento, signal }),
    enabled: suportado && autorizado && !!usuario && online && !cancelado,
    staleTime: 30_000,
    refetchOnMount: "always",
    retry: false,
  });

  // A guarda do GET nega 403 antes do serviço: é a permissão revogada no servidor. Relê a
  // permissão efetiva (a ação some) em vez de oferecer "Verificar de novo" sem fim — o molde do
  // ExcluirMovimentacao (D-PROD-266).
  const negadoNoServidor = elegibilidade.isError && ehRecusaDePermissao(elegibilidade.error);
  React.useEffect(() => {
    if (negadoNoServidor) queryClient.invalidateQueries({ queryKey: ["permissao-efetiva"] });
  }, [negadoNoServidor, queryClient]);

  if (!suportado || cancelado || !autorizado) return null;

  /** @type {any} */
  const e = elegibilidade.data;
  const pendenteAgora = lerPendenteCocho(escopo, evento.id);
  const elegivelAgora = elegibilidade.isSuccess && e?.elegivel === true && !elegibilidade.isFetching;
  const motivoPronto = motivo.trim().length >= 3 && motivo.trim().length <= 500;
  const podeEnviar = online && motivoPronto && !enviando && (elegivelAgora || desconhecido);

  const estado = (() => {
    // D-PROD-298: sem internet, a exclusão fica no aparelho e sobe quando a internet voltar.
    if (!online) return { habilitado: true, motivo: t("livestock.semInternetAExclusaoFicaNoCelular", "Sem internet: a exclusão fica no celular e vai ao sistema quando a internet voltar.") };
    if (pendenteAgora) return { habilitado: true, motivo: t("livestock.exclusaoAnteriorSemConfirmacaoDoServidorAbra", "Exclusão anterior sem confirmação do servidor: abra para reenviar a mesma operação.") };
    if (negadoNoServidor) return { habilitado: false, motivo: MENSAGENS_CODIGO.ACAO_NAO_PERMITIDA };
    if (elegibilidade.isError) return { habilitado: false, motivo: t("livestock.naoFoiPossivelVerificarNoServidorNada", "Não foi possível verificar no servidor. Nada foi alterado."), tentarDeNovo: true };
    if (!e || elegibilidade.isFetching) return { habilitado: false, motivo: t("livestock.conferindoNoServidor2", "Conferindo no servidor…"), verificando: true };
    if (!e.elegivel) return { habilitado: false, motivo: mensagemDoCancelamento(e.codigo, e.reason, e.detalhes ?? {}) };
    return { habilitado: true, motivo: null };
  })();

  // D-PROD-298: sem internet, confirma e guarda a exclusão (o servidor confere tudo quando ela subir).
  const excluirSemInternet = async () => {
    const ok = await pedirConfirmacao({
      titulo: t("livestock.excluirLancamentoSemInternet", "Excluir lançamento sem internet?"),
      descricao:
        t("livestock.aExclusaoFicaGuardadaNesteCelularE", "A exclusão fica guardada neste celular e vai ao sistema quando a internet voltar. Lá, o estoque volta ao depósito e o período anterior é reaberto. Se o sistema recusar, ela aparece em \"Sincronização\"."),
      textoConfirmar: t("common.excluir", "Excluir"),
      perigo: true,
    });
    if (!ok) return;
    const pendente = lerPendenteCocho(escopo, evento.id);
    try {
      await cancelarLancamentoCochoSemInternet({ evento, motivo: pendente?.motivo || "Excluído pelo histórico do mapa", operationId: pendente?.operation_id || novaChave() });
      limparPendente(escopo, evento.id);
      setCancelado(true);
      toast.success(t("livestock.lancamentoExcluido2", "Lançamento excluído."));
      // Sem gravar no cache: as telas releem e a visão do que espera envio tira o lançamento.
      await invalidarCachesDoMapa(queryClient, [
        "suplementacao-ponto", "eventos-ponto", "ultimo-evento-ponto", "eventos-recentes-ponto", "mapa-eventos-supl", "mapa-pontos-supl",
        "lotes-nota-suplementacao", "saldo-deposito", "movimentacoes-deposito-detalhe", "mapa-eventosSuplementacao", "estoqueLotes",
      ]);
      window.dispatchEvent(new CustomEvent("atualizar-mapa", { detail: { cacheKeys: ["eventosSuplementacao", "estoqueLotes"] } }));
      onCancelado?.();
    } catch (erro) {
      toast.error(/** @type {any} */ (erro)?.message || t("livestock.naoFoiPossivelExcluirAgora", "Não foi possível excluir agora."));
    }
  };

  const abrir = () => {
    if (!online) {
      void excluirSemInternet();
      return;
    }
    const pendente = lerPendenteCocho(escopo, evento.id);
    if (pendente) {
      chaveRef.current = pendente.operation_id;
      setMotivo(pendente.motivo);
      setDesconhecido(true);
    } else {
      chaveRef.current = novaChave();
      setMotivo(MOTIVO_EXCLUSAO_MAPA);
      setDesconhecido(false);
    }
    setRecusa(null);
    setAberto(true);
    elegibilidade.refetch();
  };

  const fechar = (valor) => {
    if (!valor && enviando) return;
    if (!valor && desconhecido) {
      pedirConfirmacao({
        titulo: t("livestock.exclusaoSemConfirmacao", "Exclusão sem confirmação"),
        descricao: t("livestock.oServidorAindaNaoConfirmouEstaExclusao", "O servidor ainda não confirmou esta exclusão. A operação fica guardada e será reenviada com a mesma chave quando você abrir de novo. Fechar mesmo assim?"),
        textoConfirmar: t("common.fechar", "Fechar"),
        textoCancelar: t("livestock.continuarAqui", "Continuar aqui"),
      }).then((ok) => {
        if (ok) setAberto(false);
      });
      return;
    }
    setAberto(valor);
  };

  const confirmar = async () => {
    if (!podeEnviar) return;
    setEnviando(true);
    setRecusa(null);
    const operationId = chaveRef.current || novaChave();
    chaveRef.current = operationId;
    gravarPendente(escopo, evento.id, { operation_id: operationId, motivo: motivo.trim() });
    try {
      await cancelarLancamentoCocho({ evento, motivo: motivo.trim(), operationId });
      limparPendente(escopo, evento.id);
      setDesconhecido(false);
      setAberto(false);
      setCancelado(true);
      toast.success(t("livestock.lancamentoExcluido2", "Lançamento excluído."));
      await recarregar(queryClient, evento);
      onCancelado?.();
    } catch (erro) {
      const { codigo, reason, details } = doServidor(erro);
      if (codigo === "CANCELAMENTO_JA_REALIZADO" || codigo === "SUPLEMENTACAOEVENTO_NOT_FOUND") {
        limparPendente(escopo, evento.id);
        setDesconhecido(false);
        setAberto(false);
        setCancelado(true);
        toast.success(MENSAGENS_CODIGO[codigo]);
        await recarregar(queryClient, evento);
        onCancelado?.();
      } else if (ehRecusaDefinitiva(codigo)) {
        // O servidor respondeu: nada foi gravado; a próxima tentativa é outra operação.
        limparPendente(escopo, evento.id);
        setDesconhecido(false);
        setRecusa(mensagemDoCancelamento(codigo, reason, details));
        chaveRef.current = novaChave();
        setMotivo(MOTIVO_EXCLUSAO_MAPA); // D-PROD-270: operação nova = motivo fixo
        if (ehRecusaDePermissao(erro)) queryClient.invalidateQueries({ queryKey: ["permissao-efetiva"] });
        else elegibilidade.refetch();
        if (codigo === "SUPLEMENTACAO_CANCELAMENTO_BLOQUEADO") invalidarCachesDoMapa(queryClient, ["suplementacao-ponto", "mapa-eventos-supl"]);
      } else {
        setDesconhecido(true);
      }
    } finally {
      setEnviando(false);
    }
  };

  const idMotivo = `motivo-cancelamento-cocho-${evento.id}`;
  return (
    <div className="flex flex-col items-start gap-1" data-estado-cancelamento={estado.habilitado ? "elegivel" : estado.verificando ? "verificando" : "bloqueado"}>
      <div className="flex flex-wrap items-center gap-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={`ds-botao--perigo h-8 text-xs ${estado.habilitado ? "text-[color:var(--ds-erro)]" : "text-[color:var(--ds-texto-2)]"}`}
          disabled={!estado.habilitado}
          aria-describedby={estado.motivo ? idMotivo : undefined}
          onClick={(ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            if (estado.habilitado) abrir();
          }}
        >
          {rotulo}
        </Button>
        {estado.tentarDeNovo ? (
          <Button type="button" variant="ghost" size="sm" className="ds-botao--texto h-8 text-xs text-[color:var(--ds-texto-2)]" onClick={() => elegibilidade.refetch()}>
            {t("livestock.verificarDeNovo", "Verificar de novo")}
          </Button>
        ) : null}
      </div>
      {estado.motivo ? (
        <p id={idMotivo} className="max-w-full text-[11px] leading-snug text-[color:var(--ds-texto-2)]">
          {estado.motivo}
        </p>
      ) : null}
      <B1Janela
        aberto={aberto}
        onFechar={() => fechar(false)}
        titulo={t("livestock.excluirLancamentoDoCocho", "Excluir lançamento do cocho")}
        descricao={
          <>
              {evento.ponto_nome ? `${evento.ponto_nome} · ` : ""}
              {evento.produto || t("livestock.suplementacao", "Suplementação")}
              {tn("livestock.oLancamentoSaiDosHistoricosDoCocho", "{{valor}}. O lançamento sai dos históricos do cocho, do pasto e do lote e o estoque volta ao depósito; o registro da exclusão fica na auditoria.", { valor: evento.data_lancamento ? ` · ${diaBR(evento.data_lancamento)}` : "" })}
          </>
        }
      >
          {!online ? <div role="alert" className="text-sm text-[color:var(--ds-aviso-texto)]">{t("livestock.semConexaoAExclusaoSoEFeita3", "Sem conexão. A exclusão só é feita online.")}</div> : null}
          {online && elegibilidade.isFetching ? <div role="status" className="text-sm text-[color:var(--ds-texto-2)]">{t("livestock.conferindoNoServidor", "Conferindo no servidor...")}</div> : null}
          {elegivelAgora ? (
            <ul className="list-disc space-y-0.5 pl-4 text-xs text-[color:var(--ds-texto)]" aria-label={t("livestock.oQueAExclusaoFaz", "O que a exclusão faz")}>
              {descreverEfeitos(e.efeitos).map((linha) => (
                <li key={linha}>{linha}</li>
              ))}
            </ul>
          ) : null}
          {elegivelAgora && e?.efeitos?.recalculo ? (
            <PreviaRecalculoExclusao empresaId={evento.empresa_id} movimentoIds={[evento.movimentacao_estoque_id]} className="text-xs" />
          ) : null}
          {e && e.elegivel === false && !elegibilidade.isFetching && !desconhecido ? (
            <div role="alert" className="rounded-[var(--ds-r-campo)] border border-[color:var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] px-2 py-1.5 text-xs text-[color:var(--ds-aviso-texto)]">
              {mensagemDoCancelamento(e.codigo, e.reason, e.detalhes ?? {})}
            </div>
          ) : null}
          <div className="space-y-2">
            {desconhecido ? (
              <div role="alert" className="rounded-[var(--ds-r-campo)] border border-[color:var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] px-2 py-1.5 text-xs text-[color:var(--ds-aviso-texto)]">
                {t("livestock.semConfirmacaoDoServidorAExclusaoPode", "Sem confirmação do servidor. A exclusão pode ou não ter sido concluída. Reenvie: a MESMA operação é repetida e nunca é aplicada duas vezes.")}
              </div>
            ) : null}
            {recusa ? (
              <div role="alert" className="rounded-[var(--ds-r-campo)] border border-[color:var(--ds-erro-borda)] bg-[var(--ds-erro-fundo)] px-2 py-1.5 text-xs text-[color:var(--ds-erro)]">
                {recusa}
              </div>
            ) : null}
            <div className="flex justify-end gap-2">
              <BotaoVoltar onClick={() => fechar(false)} disabled={enviando} />
              <Button type="button" variant="destructive" size="sm" disabled={!podeEnviar} onClick={confirmar}>
                {enviando ? t("livestock.excluindo", "Excluindo...") : desconhecido ? t("livestock.tentarDeNovo", "Tentar de novo") : t("livestock.excluirLancamento", "Excluir lançamento")}
              </Button>
            </div>
          </div>
      </B1Janela>
    </div>
  );
}
