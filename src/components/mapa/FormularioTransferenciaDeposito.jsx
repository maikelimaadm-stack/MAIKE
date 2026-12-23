import React, { useEffect, useMemo, useRef, useState } from "react";
import { listarTodosLocais, listarTodosProdutos, listarTodosLotesNota } from "@/services/estoqueMapaService";
import { getCurrentUser } from "@/services/sessionService";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import B1Select from "@/components/cadastro/base1/B1Select";
import LancField from "@/components/cadastro/base1/LancField";
import { B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { LancLoteForm, LancLoteGrade, LancLoteAviso, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import { Cartao } from "@/components/lotes/LancLotePadrao";
import AutocompleteGenerico from "../financeiro/AutocompleteGenerico";
import { toast } from "sonner";
import {
  normalizeText,
  obterSaldoTransferivelProduto,
} from "../suplementacao/estoqueSuplementacaoUtils";
import { registrarTransferenciaEntreLocais } from "@/services/suplementacaoEstoqueService";
import { formatQuantidadeTecnica } from "../suplementacao/formatters";
import { produtoSuportaSacos, kgParaSacos } from "../suplementacao/unidadeConversaoUtils";
import { canonicoDigitado, conversaoEscolhida, opcoesDeUnidade, quantidadeEmEstoque, rotuloDoEstoque, textoDaConversao, unidadeDeEstoqueDoProduto } from "@/lib/unidadeLancamentoRegras";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { listEmpresas } from "@/services/empresaService";
import { hojeNoFuso } from "@/lib/diaCivil";
import { invalidarEstoque } from "@/lib/invalidarEstoque";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { refreshMapaCacheEntry } from "@/services/mapaCacheService";
import { motivoDaEspera } from "@/lib/offline/sincronizacao/motorDeSincronizacao";
import { invalidarCachesDoMapa } from "./invalidarCachesMapa";
import { lerDigitado } from "@/domain/numeroPtBR";
import { decimalNoCampo, numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** Quantidade gravada → texto do campo, no formato da empresa. @param {unknown} v */
const noCampo = (v) => (v === null || v === undefined || v === "" ? "" : decimalNoCampo(Number(v)));

/**
 * D-PROD-268 — `operation_id` PERSISTIDA por envio. Antes cada clique gerava chave nova:
 * se a resposta se perdia (rede, timeout) depois do commit, o reenvio virava SEGUNDA
 * transferência. Agora a chave nasce no primeiro envio de um conteúdo (assinatura dos campos
 * escolhidos) e fica gravada até uma resposta DEFINITIVA do servidor; reenviar o MESMO
 * conteúdo reusa a MESMA chave. Conteúdo diferente = operação nova. Por tenant + usuário +
 * depósito + sentido.
 *
 * Travas contra o reuso errado da chave (revisão da D-PROD-268):
 *  - a pendência VENCE em `JANELA_REENVIO_MS` (15 min, muito acima do pior caso do servidor):
 *    uma transferência legítima igual, lançada mais tarde, nasce com chave nova;
 *  - `replay: true` NUNCA é mostrado como "registrada": avisa que o envio anterior já tinha sido
 *    gravado e nada novo foi gravado; o formulário fica aberto e a pendência é limpa (um novo
 *    envio, consciente, é outra operação);
 *  - `IDEMPOTENCY_CONFLICT` (a chave já foi usada com outro corpo — o rateio FIFO calculado no
 *    navegador muda quando o 1º envio esgotou um lote) prova que o envio anterior chegou ao
 *    servidor: a chave FICA (o reenvio repete o 409, nunca grava a segunda) e a tela manda
 *    conferir o histórico;
 *  - com pendência do mesmo conteúdo e saldo local que já não cobre a quantidade, o aviso é o
 *    mesmo "pode já ter sido registrada" (e não "saldo insuficiente").
 */
export const JANELA_REENVIO_MS = 15 * 60 * 1000;
export const TEXTO_TRANSFERENCIA_TALVEZ_REGISTRADA =
  "Esta transferência pode já ter sido registrada no envio anterior. Confira o histórico do depósito antes de enviar de novo.";
export const TEXTO_TRANSFERENCIA_JA_REGISTRADA =
  "Esta transferência já tinha sido registrada no envio anterior; nada novo foi gravado. Para lançar outra igual, envie de novo.";
const chaveDoEnvioPendente = (escopo, depositoId, direcao) => `maike_transferencia_deposito_envio:${escopo}:${depositoId}:${direcao}`;
const novaChaveDeEnvio = () =>
  `transf-${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
/** @typedef {{ assinatura: string, operation_id: string, em: number }} EnvioPendente */
/** Pendência gravada e ainda dentro da janela; vencida (ou sem `em`) é descartada. @returns {EnvioPendente | null} */
const lerEnvioPendente = (chave) => {
  try {
    const dados = JSON.parse(window.localStorage.getItem(chave) || "null");
    if (!dados || typeof dados.assinatura !== "string" || typeof dados.operation_id !== "string") return null;
    if (!Number.isFinite(dados.em) || Date.now() - dados.em > JANELA_REENVIO_MS || dados.em > Date.now() + 60 * 1000) {
      window.localStorage.removeItem(chave);
      return null;
    }
    return dados;
  } catch {
    return null;
  }
};
const gravarEnvioPendente = (chave, dados) => {
  try {
    window.localStorage.setItem(chave, JSON.stringify(dados));
  } catch {
    /* sem storage: vale a chave em memória (ref) */
  }
};
const limparEnvioPendente = (chave) => {
  try {
    window.localStorage.removeItem(chave);
  } catch {
    /* idem */
  }
};
/** Resultado desconhecido (a chave FICA): sem código do servidor (rede/timeout) ou conflito transitório. */
const CODIGOS_QUE_GUARDAM_A_CHAVE = new Set(["CONCURRENCY_CONFLICT", "IDEMPOTENCY_IN_PROGRESS", "INTERNAL_ERROR", "IDEMPOTENCY_CONFLICT"]);
const codigoDoErro = (erro) => (typeof erro?.cause?.code === "string" ? erro.cause.code : null);
/** Resposta DEFINITIVA do servidor (nada a reenviar com esta chave); o resto guarda a chave. */
const respostaDefinitiva = (erro) => {
  const codigo = codigoDoErro(erro);
  return Boolean(codigo) && !CODIGOS_QUE_GUARDAM_A_CHAVE.has(codigo);
};

/**
 * Entrada e Saída do depósito (transferência entre locais de estoque), no desenho do
 * lançamento de manejo (D-PROD-222): `LancLoteForm` com os campos em `LancField`
 * (rótulo dentro da caixa), a grade de duas colunas, o resumo Origem · Destino ·
 * Saldo num `LancLoteAviso` neutro e a ação no `LancLoteRodape` — dentro do
 * `LancLoteDialogo` ela vira o ✕/✓ do cabeçalho; fora dele, o rodapé Cancelar/ação.
 * Os campos, as validações e as mensagens, as conversões (kg/sacas), o envio, o
 * refresh do cache do mapa e as invalidações são os de antes: só a apresentação mudou.
 *
 * @param {{
 *   deposito: any,
 *   initialDirection?: string,
 *   onSuccess?: () => void,
 *   onCancel?: () => void,
 *   edicao?: null | { operationId: string, direcao: string, produto_id: string, quantidade: number,
 *     local_origem_id: string, local_destino_id: string, data_movimentacao?: string|null, observacoes?: string,
 *     unidade_lancamento?: string|null, quantidade_lancamento?: string|null },
 * }} props
 *   D-PROD-310: a quantidade pode ser digitada numa unidade de conversão do cadastro do produto (o seletor "Unidade"
 *   lista o kg/L e as conversões ATIVAS); a conta aparece embaixo ("= 250 kg") e o servidor converte pelo cadastro.
 *   `initialDirection`: "entrada" (o depósito recebe de outro local) ou "saida"
 *   (o depósito manda para outro local).
 *   `edicao` (D-PROD-298): corrigir a transferência que ainda não subiu (abre preenchida; salvar a
 *   substitui na fila, na mesma posição; o saldo não desconta ela mesma).
 */
export default function FormularioTransferenciaDeposito({ deposito, initialDirection = "entrada", onSuccess, onCancel, edicao = null }) {
  const empresaSelecionadaId = useEmpresaSelecionadaId();
  const queryClient = useQueryClient();
  const direction = edicao?.direcao || initialDirection;
  const opEmEdicao = edicao?.operationId ?? null;
  const [localRelacionadoId, setLocalRelacionadoId] = useState(
    edicao ? String((direction === "entrada" ? edicao.local_origem_id : edicao.local_destino_id) ?? "") : ""
  );
  const [produtoId, setProdutoId] = useState(edicao?.produto_id ? String(edicao.produto_id) : "");
  const [quantidade, setQuantidade] = useState(edicao ? noCampo(edicao.unidade_lancamento ? edicao.quantidade_lancamento : edicao.quantidade) : "");
  // A data PADRÃO é o dia civil da FAZENDA (`Empresa.fuso_horario`, D-PROD-155/178), como no
  // lançamento do cocho: o dia em UTC (`toISOString`) gravava a movimentação da noite no dia seguinte.
  // Sem fuso (ou enquanto ele não chega), o relógio do navegador.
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
  const hojeFazenda = hojeNoFuso(fusoFazenda);
  const [dataMovimentacao, setDataMovimentacao] = useState(() => (edicao?.data_movimentacao ? String(edicao.data_movimentacao).slice(0, 10) : hojeNoFuso(null)));
  // A data que a pessoa escolheu não é trocada quando o fuso chega; o padrão é aplicado uma vez.
  const dataEditada = useRef(Boolean(edicao?.data_movimentacao));
  const padraoDoFusoAplicado = useRef(false);
  useEffect(() => {
    if (!fusoFazenda || padraoDoFusoAplicado.current) return;
    padraoDoFusoAplicado.current = true;
    if (dataEditada.current) return;
    setDataMovimentacao(hojeNoFuso(fusoFazenda));
  }, [fusoFazenda]);
  const [observacoes, setObservacoes] = useState(edicao?.observacoes ?? "");
  // D-PROD-310: '' = a unidade de estoque (kg ou L); senão, a sigla de uma conversão do produto.
  const [unidadeInput, setUnidadeInput] = useState(edicao?.unidade_lancamento ? String(edicao.unidade_lancamento) : "");
  const [saving, setSaving] = useState(false);
  const envioRef = useRef(/** @type {EnvioPendente | null} */ (null));
  const [aviso, setAviso] = useState(/** @type {string | null} */ (null));

  const { data: user } = useQuery({ queryKey: ["user-transferencia-deposito"], queryFn: () => getCurrentUser() });
  const { data: locais = [] } = useQuery({ queryKey: ["locais-estoque-deposito"], queryFn: () => listarTodosLocais() });

  const { data: produtos = [] } = useQuery({
    queryKey: ["produtos-suplementacao-transferencia", empresaSelecionadaId],
    queryFn: async () => {
      const all = await listarTodosProdutos();
      return all.filter((p) => p.empresa_id === empresaSelecionadaId);
    },
    enabled: !!empresaSelecionadaId,
  });

  const { data: lotesNota = [] } = useQuery({
    queryKey: ["estoque-lotes-transferencia", empresaSelecionadaId, opEmEdicao],
    queryFn: async () => {
      // D-PROD-298: editando, o saldo não desconta a própria transferência em edição.
      const all = await listarTodosLotesNota({ ignorar: opEmEdicao });
      return all.filter((l) => l.empresa_id === empresaSelecionadaId && l.status === "Disponivel");
    },
    enabled: !!empresaSelecionadaId,
  });

  // Local inativo não recebe estoque (o servidor recusa `local_inativo`): fora da lista de DESTINO.
  // Como ORIGEM (entrada) continua, para tirar o saldo que ficou nele.
  const outrosLocais = useMemo(() => {
    return locais
      .filter((l) => l.id !== deposito.local_estoque_id && (direction !== "saida" || l.ativo !== false))
      .sort((a, b) => (a.nome || "").localeCompare(b.nome || "", "pt-BR", { sensitivity: "base" }));
  }, [locais, deposito.local_estoque_id, direction]);

  const localOrigemId = direction === "entrada" ? localRelacionadoId : deposito.local_estoque_id;
  const localOrigemNome = direction === "entrada"
    ? outrosLocais.find((l) => l.id === localRelacionadoId)?.nome || ""
    : deposito.local_estoque_nome;
  const localDestinoId = direction === "entrada" ? deposito.local_estoque_id : localRelacionadoId;
  const localDestinoNome = direction === "entrada"
    ? deposito.local_estoque_nome
    : outrosLocais.find((l) => l.id === localRelacionadoId)?.nome || "";

  const localFonteId = direction === "entrada" ? localRelacionadoId : deposito.local_estoque_id;
  const localFonteNome = direction === "entrada"
    ? outrosLocais.find((l) => l.id === localRelacionadoId)?.nome || ""
    : deposito.local_estoque_nome;

  // Filter products: only those with saldo in the SOURCE local
  const produtosDisponiveis = useMemo(() => {
    if (!localFonteId) return [];
    return produtos.filter((p) => {
      const tipoUsoNutricaoAnimal = normalizeText(p.tipo_uso || "") === normalizeText("Nutrição Animal");
      if (!tipoUsoNutricaoAnimal) return false;
      return obterSaldoTransferivelProduto({ produto: p, lotesNota, localEstoqueId: localFonteId, localEstoqueNome: localFonteNome }) > 0;
    });
  }, [direction, localRelacionadoId, deposito.local_estoque_id, produtos, lotesNota, localFonteId, localFonteNome]);

  const produtoSelecionado = useMemo(() => produtos.find((p) => p.id === produtoId) || null, [produtos, produtoId]);
  const suportaSacos = useMemo(() => produtoSelecionado ? produtoSuportaSacos(produtoSelecionado) : false, [produtoSelecionado]);
  const pesoPorSaco = Number(produtoSelecionado?.peso_por_saco_kg || 0);

  const saldoDisponivel = useMemo(() => {
    if (!produtoSelecionado || !localOrigemId) return 0;
    return obterSaldoTransferivelProduto({ produto: produtoSelecionado, lotesNota, localEstoqueId: localOrigemId, localEstoqueNome: localOrigemNome });
  }, [produtoSelecionado, localOrigemId, localOrigemNome, lotesNota]);

  // D-PROD-310: as unidades do produto (a de estoque e as conversões ATIVAS; a transferência não é compra nem venda).
  const opcoesUnidade = useMemo(() => opcoesDeUnidade(produtoSelecionado, { rotuloEstoque: "sigla" }), [produtoSelecionado]);
  const unidadeEscolhida = conversaoEscolhida(produtoSelecionado, unidadeInput);
  const quantidadeCanonica = canonicoDigitado(quantidade);

  const saldoEmSacos = useMemo(() => {
    if (!suportaSacos || pesoPorSaco <= 0) return 0;
    return kgParaSacos(saldoDisponivel, pesoPorSaco);
  }, [saldoDisponivel, suportaSacos, pesoPorSaco]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!localRelacionadoId) return toast.error(t("inventory.selecioneOLocal", "Selecione o local."));
    if (!dataMovimentacao) return toast.error(t("inventory.informeADataDaMovimentacao", "Informe a data da movimentação."));
    if (dataMovimentacao > hojeFazenda) return toast.error(t("inventory.aDataDaMovimentacaoNaoPodeSer", "A data da movimentação não pode ser futura."));
    if (!produtoSelecionado) return toast.error(t("inventory.selecioneUmProduto", "Selecione um produto."));

    // D-PROD-310: numa unidade de conversão, a quantidade em kg/L é a mesma conta do servidor (que confere).
    const emEstoque = unidadeEscolhida ? quantidadeEmEstoque(produtoSelecionado, unidadeEscolhida, quantidadeCanonica) : null;
    const quantidadeFinal = unidadeEscolhida ? Number(emEstoque ?? 0) : lerDigitado(quantidade) ?? 0;
    if (!(quantidadeFinal > 0)) return toast.error(t("inventory.informeUmaQuantidadeValida", "Informe uma quantidade válida."));

    // Mesma chave para o MESMO conteúdo até a resposta definitiva (D-PROD-268), dentro da janela.
    const chaveStorage = chaveDoEnvioPendente(`${user?.cliente_id ?? "-"}:${user?.id ?? user?.usuario_id ?? "-"}`, deposito.id, direction);
    const assinatura = JSON.stringify([empresaSelecionadaId, produtoSelecionado.id, localOrigemId, localDestinoId, quantidadeFinal, dataMovimentacao, observacoes, ...(unidadeEscolhida ? [unidadeEscolhida, quantidadeCanonica] : [])]);
    const daMemoria = envioRef.current?.assinatura === assinatura && Date.now() - envioRef.current.em <= JANELA_REENVIO_MS ? envioRef.current : null;
    const gravado = lerEnvioPendente(chaveStorage);
    const anterior = daMemoria ?? (gravado?.assinatura === assinatura ? gravado : null);

    if (quantidadeFinal > saldoDisponivel) {
      // Com pendência do mesmo conteúdo, o saldo que falta é provavelmente o do envio anterior que gravou.
      if (!anterior) return toast.error(t("inventory.quantidadeMaiorQueOSaldoDisponivel", "Quantidade maior que o saldo disponível."));
      setAviso(t("inventory.estaTransferenciaPodeJaTerSidoRegistrada", "Esta transferência pode já ter sido registrada no envio anterior. Confira o histórico do depósito antes de enviar de novo."));
      return toast.warning(t("inventory.estaTransferenciaPodeJaTerSidoRegistrada", "Esta transferência pode já ter sido registrada no envio anterior. Confira o histórico do depósito antes de enviar de novo."));
    }

    const envio = anterior ?? { assinatura, operation_id: novaChaveDeEnvio(), em: Date.now() };
    envioRef.current = envio;
    gravarEnvioPendente(chaveStorage, envio);
    setAviso(null);

    const recarregar = async () => {
      // O histórico do depósito e o mapa leem primeiro o IndexedDB, e o refresh comum respeita o intervalo
      // de 60 s: sem `force` a transferência recém-gravada não aparecia ao reabrir o histórico.
      await Promise.all([
        refreshMapaCacheEntry("movimentacaoEstoque", empresaSelecionadaId, { force: true }),
        refreshMapaCacheEntry("estoqueLotes", empresaSelecionadaId, { force: true }),
      ]).catch(() => {});
      invalidarCachesDoMapa(queryClient, ["estoque-lotes-transferencia", "saldo-deposito", "cochos-vinculados-deposito", "lotes-nota-suplementacao", "mapa-pontos-supl", "movimentacoes", "produtos", "historico-deposito", "movimentacoes-deposito-detalhe"]);
      void invalidarEstoque(queryClient);
    };

    setSaving(true);
    try {
      const resposta = await registrarTransferenciaEntreLocais({
        empresaId: empresaSelecionadaId, produto: produtoSelecionado,
        quantidade: quantidadeFinal, localOrigemId, localOrigemNome, localDestinoId, localDestinoNome,
        observacoes: observacoes || `${direction === 'entrada' ? 'Entrada' : 'Saída'} pelo depósito ${deposito.nome_ponto}`, lotesNota,
        dataMovimentacao,
        operationId: opEmEdicao || envio.operation_id,
        ...(opEmEdicao ? { edicao: opEmEdicao } : {}),
        ...(unidadeEscolhida ? { unidadeLancamento: unidadeEscolhida, quantidadeLancamento: quantidadeCanonica } : {}),
      });
      envioRef.current = null;
      limparEnvioPendente(chaveStorage);
      if (resposta?.aguardandoEnvio) {
        // D-PROD-296: sem internet, ficou no aparelho (o motor envia depois com esta chave).
        // O saldo e o histórico do depósito já mostram, com "aguardando envio" (D-PROD-301).
        invalidarCachesDoMapa(queryClient, ["estoque-lotes-transferencia", "saldo-deposito", "cochos-vinculados-deposito", "lotes-nota-suplementacao", "mapa-pontos-supl", "produtos", "transferencias-aguardando", "movimentacoes-deposito-detalhe", "historico-deposito"]);
        // Atrás de um registro recusado do mesmo depósito ela não sobe, nem com internet, até a pessoa resolver aquele.
        if ((await motivoDaEspera(resposta.operation_id).catch(() => null)) === "atencao") {
          toast.warning(t("inventory.transferenciaGuardadaAtrasDeUmRegistro", "Transferência guardada neste aparelho, mas ainda não vai subir. Há um registro anterior deste depósito que precisa de atenção: resolva em Sincronização."));
        } else {
          toast.success(opEmEdicao ? t("inventory.transferenciaCorrigida", "Transferência corrigida.") : t("inventory.transferenciaRegistrada", "Transferência registrada."));
        }
        onSuccess?.();
        return;
      }
      await recarregar();
      if (resposta?.replay === true) {
        // O servidor devolveu o envio ANTERIOR desta chave: nada novo foi gravado. Não é "registrada".
        setAviso(t("inventory.estaTransferenciaJaTinhaSidoRegistradaNo", "Esta transferência já tinha sido registrada no envio anterior; nada novo foi gravado. Para lançar outra igual, envie de novo."));
        toast.warning(t("inventory.estaTransferenciaJaTinhaSidoRegistradaNo", "Esta transferência já tinha sido registrada no envio anterior; nada novo foi gravado. Para lançar outra igual, envie de novo."));
        return;
      }
      toast.success(t("inventory.transferenciaRegistrada", "Transferência registrada."));
      onSuccess?.();
    } catch (error) {
      if (respostaDefinitiva(error)) {
        envioRef.current = null;
        limparEnvioPendente(chaveStorage);
      }
      if (codigoDoErro(error) === "IDEMPOTENCY_CONFLICT") {
        // A chave já está no servidor: o envio anterior chegou. Mostra o que foi gravado; a chave fica.
        await recarregar();
        setAviso(t("inventory.estaTransferenciaPodeJaTerSidoRegistrada", "Esta transferência pode já ter sido registrada no envio anterior. Confira o histórico do depósito antes de enviar de novo."));
        toast.warning(t("inventory.estaTransferenciaPodeJaTerSidoRegistrada", "Esta transferência pode já ter sido registrada no envio anterior. Confira o histórico do depósito antes de enviar de novo."));
      } else {
        toast.error(getApiErrorMessage(error, t("inventory.erroAoRegistrarATransferencia", "Erro ao registrar a transferência.")));
      }
    } finally {
      setSaving(false);
    }
  };

  // Origem · Destino · Saldo: os mesmos números e textos de antes, numa linha só (quebra entre os itens).
  /** @type {Array<[string, string]>} */
  const resumo = [
    [t("inventory.origem2", "Origem"), localOrigemNome || "-"],
    [t("livestock.destino", "Destino"), localDestinoNome || "-"],
    [t("inventory.saldo2", "Saldo ({{unidade}})", { unidade: produtoSelecionado ? rotuloDoEstoque(produtoSelecionado) : "kg" }), formatQuantidadeTecnica(saldoDisponivel, 3)],
  ];
  if (suportaSacos) resumo.push([t("inventory.saldoSacas", "Saldo (sacas)"), numeroNaTela(saldoEmSacos, { minimumFractionDigits: 2, maximumFractionDigits: 2 })]);

  return (
    <LancLoteForm onSubmit={handleSubmit} data-testid="form-transferencia-deposito">
      {/* D-PROD-451: o mesmo desenho dos lançamentos de lote — campos em cartões brancos. */}
      <Cartao testId="transferencia-cartao">
      <LancLoteGrade>
        <LancField label={t("inventory.dataDaMovimentacao", "Data da movimentação")} required>
          <B1DatePicker value={dataMovimentacao} max={hojeFazenda} onChange={(v) => { dataEditada.current = true; setDataMovimentacao(v); }} className={LL_CTL} />
        </LancField>
        <LancField label={direction === "entrada" ? t("inventory.localDeOrigem2", "Local de Origem") : t("inventory.localDeDestino2", "Local de Destino")} required>
          <AutocompleteGenerico
            items={outrosLocais}
            value={localRelacionadoId}
            onChange={(v) => { setLocalRelacionadoId(v); setProdutoId(""); setQuantidade(""); }}
            placeholder={t("inventory.buscarLocal", "Buscar local...")}
            displayField="nome"
            searchFields={["nome", "numero_local"]}
            className="w-full"
            inputClassName={LL_CTL}
          />
        </LancField>
        {/* Campos de escolha do manejo (B1Select): o painel das listas no desktop e a folha no celular. */}
        <LancField label={t("inventory.produtoDeSuplementacao", "Produto de Suplementação")} required className="mk-ll__cheio">
          {/* O B1Select chama o onChange também com o item já escolhido (o Select de antes não chamava):
              só um produto DIFERENTE volta a unidade para KG e limpa a quantidade. */}
          <B1Select value={produtoId} onChange={(e) => { const v = e.target.value; if (v === produtoId) return; setProdutoId(v); setUnidadeInput(""); setQuantidade(""); }} disabled={!localFonteId} className={LL_CTL}>
            {produtosDisponiveis.map((p) => <option key={p.id} value={p.id}>{p.nome_produto} ({p.unidade_medida || t("inventory.kg", "KG")})</option>)}
          </B1Select>
        </LancField>
        {/* D-PROD-310: a unidade ao lado da quantidade — kg/L e as conversões do cadastro do produto. */}
        <LancField label={t("common.unidade", "Unidade")}>
          <B1Select value={unidadeEscolhida || (produtoSelecionado ? unidadeDeEstoqueDoProduto(produtoSelecionado) : "KG")} onChange={(e) => setUnidadeInput(e.target.value)} disabled={opcoesUnidade.length < 2} className={LL_CTL}>
            {(opcoesUnidade.length ? opcoesUnidade : [{ value: "KG", label: t("inventory.kg", "KG") }]).map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </B1Select>
        </LancField>
        <LancField label={t("inventory.quantidade3", "Quantidade ({{unidadeEscolhida}})", { unidadeEscolhida: unidadeEscolhida || (produtoSelecionado ? rotuloDoEstoque(produtoSelecionado) : "kg") })} required>
          <Input value={quantidade} onChange={(e) => setQuantidade(e.target.value)} type="text" inputMode="decimal" className={LL_CTL} placeholder="0,00" />
        </LancField>
        {/* A conta para a unidade de estoque, na linha toda, só numa unidade de conversão (sem ela, a grade de sempre). */}
        {unidadeEscolhida && quantidadeCanonica ? (
          // MODELO BASE1 DO CELULAR (D-PROD-593): no celular, a nota do modelo embaixo da linha.
          <B1TextoDeApoio classeNoComputador="mk-ll__item-rodape mk-ll__cheio" data-testid="transferencia-conversao">{textoDaConversao(produtoSelecionado, unidadeEscolhida, quantidadeCanonica)}</B1TextoDeApoio>
        ) : null}
      </LancLoteGrade>

      <LancLoteAviso tom="neutro" data-testid="transferencia-resumo">
        {resumo.map(([rotulo, valor], i) => (
          <React.Fragment key={rotulo}>
            {i > 0 ? <span aria-hidden="true"> · </span> : null}
            <span className="inline-block">{rotulo}: <b className="font-semibold">{valor}</b></span>
          </React.Fragment>
        ))}
      </LancLoteAviso>
      </Cartao>

      {aviso ? (
        <LancLoteAviso tom="ambar" role="status" data-testid="transferencia-aviso-envio-anterior">
          {aviso}
        </LancLoteAviso>
      ) : null}

      <Cartao>
      <LancField label={t("common.observacoes", "Observações")}>
        <Textarea value={observacoes} onChange={(e) => setObservacoes(e.target.value)} rows={2} className={LL_CTL} />
      </LancField>
      </Cartao>

      <LancLoteRodape
        onCancelar={onCancel}
        textoAcao={direction === "entrada" ? t("inventory.registrarEntrada", "Registrar Entrada") : t("inventory.registrarSaida", "Registrar Saída")}
        textoEnviando={t("inventory.salvando", "Salvando...")}
        enviando={saving}
      />
    </LancLoteForm>
  );
}