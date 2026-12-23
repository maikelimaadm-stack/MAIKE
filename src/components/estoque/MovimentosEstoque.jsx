import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { B1MenuAcoesDaLinha } from "@/components/cadastro/base1/B1AcoesDaLinha";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { FiltrosDaTelaContext } from "@/components/cadastro/base1/FiltrosRapidos";
import AbasEstoque from "@/components/estoque/AbasEstoque";
import JanelaEntradaEstoque, { chaveDetalheEntrada } from "@/components/estoque/JanelaEntradaEstoque";
import JanelaMovimentoEstoque from "@/components/estoque/JanelaMovimentoEstoque";
import TelaNovoMovimentoEstoque, { FORMULARIO_NOVO_MOVIMENTO_ID, tituloDoMovimento } from "@/components/estoque/TelaNovoMovimentoEstoque";
import JanelaSaidaEstoque, { chaveDetalheSaida } from "@/components/estoque/JanelaSaidaEstoque";
import JanelaAjusteEstoque from "@/components/estoque/JanelaAjusteEstoque";
import { AvisoGestao } from "@/components/gestao/GestaoFormParts";
import CancelarTransferenciaDeposito from "@/components/mapa/deposito/CancelarTransferenciaDeposito";
import JanelaExcluirTransferenciaGrupo from "@/components/estoque/JanelaExcluirTransferenciaGrupo";
import { usePodeCancelarLancamentosEstoque } from "@/components/mapa/deposito/usePodeCancelarLancamentosEstoque";
import { opcoesDeDeposito } from "@/components/estoque/SaldoEstoque";
import TabelaDocumentosEstoque, {
  DOCUMENTOS_ESTOQUE_CAMPOS_CARD,
  DOCUMENTOS_ESTOQUE_COLUNAS,
  DOCUMENTOS_ESTOQUE_STORAGE_KEY,
  produtosDoDocumento,
  rotuloDoDocumento,
  textoBuscaDocumento,
  valorDoCampoDocumento,
} from "@/components/estoque/TabelaDocumentosEstoque";
import TabelaMovimentosEstoque, {
  MOVIMENTOS_ESTOQUE_CAMPOS_CARD,
  MOVIMENTOS_ESTOQUE_COLUNAS,
  MOVIMENTOS_ESTOQUE_STORAGE_KEY,
  textoBuscaMovimento,
  valorDoCampoMovimento,
} from "@/components/estoque/TabelaMovimentosEstoque";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { hojeNoFuso } from "@/lib/diaCivil";
import { depositosDoFiltro, depositoValeParaProduto } from "@/lib/depositosDoProduto";
import { listEmpresas } from "@/services/empresaService";
import { OPCOES_EXCLUIDOS, OPCOES_ORIGEM, OPCOES_TIPO, documentoDaLinha, ehDia, rotuloDoMovimento } from "@/lib/estoqueConsultaRegras";
import { detalharEntradaEstoque } from "@/services/estoqueEntradasService";
import { detalharSaidaEstoque } from "@/services/estoqueSaidasService";
import { listarDepositosDoFiltro, listarDocumentosEstoque, listarMovimentosEstoque, listarProdutosDoFiltro } from "@/services/estoqueConsultaService";
import { invalidarEstoque } from "@/lib/invalidarEstoque";
import { mensagensDosAvisos } from "@/lib/vinculoEstoqueRegras";
import { usePedidoDeRegistro } from "@/hooks/useVinculosDaTela";
import { TIPOS_DO_MOVIMENTO, vinculosDoMovimento } from "@/lib/vinculos/vinculosDaLinha";
import { abrirVinculos, registroAtendido } from "@/lib/vinculos/vinculosBus";
import { t } from "@/lib/i18n";
import AreaPermissaoExplicita from "@/components/common/PermissaoExplicita";

const NO_OP = () => {};

/** D-PROD-418: a escolha "Ver por documento / por produto" fica guardada no aparelho. */
const CHAVE_VISAO = "estoque_movimentos_visao_v1";
const OPCOES_VISAO = [
  { value: "documento", get label() { return t("inventory.porDocumento", "Por documento"); } },
  { value: "produto", get label() { return t("inventory.porProduto", "Por produto"); } },
];

/** Opções do filtro de produto: "Todos" + os produtos (+ o escolhido, mesmo fora das 100 primeiras). */
export const opcoesDeProduto = (/** @type {Array<{ id: string, nome: string }>} */ produtos, /** @type {{ id: string, nome: string }|null} */ atual) => {
  const lista = atual && !produtos.some((p) => p.id === atual.id) ? [atual, ...produtos] : produtos;
  return [{ value: "", label: t("inventory.todosOsProdutos", "Todos os produtos") }, ...lista.map((p) => ({ value: p.id, label: p.nome }))];
};

/**
 * Aba Movimentos (D-PROD-255, P1-04): o kardex da fazenda, paginado por keyset no servidor. Filtros na faixa (produto,
 * depósito, origem, tipo, data) e busca no servidor. Uma linha abre o detalhe numa janela só, somente leitura.
 * `inicial` traz o produto e o depósito escolhidos na aba Saldo.
 * D-PROD-259: "Novo movimento" (só com a ação `entrada` da tela; o servidor bloqueia de fato) abre UMA janela em que se
 * escolhe o tipo — Entrada ou Transferência — e tudo aparece junto nesta lista. O detalhe de um movimento de entrada
 * leva ao detalhe da entrada (editar a observação, excluir), na mesma tela.
 * D-PROD-264: "Novo movimento" aparece com a ação `entrada` OU a ação `saida`; a janela só oferece os tipos que as
 * ações permitem. O detalhe de um movimento de saída manual leva ao detalhe da saída (editar a observação, excluir).
 * D-PROD-272: o mesmo para o Ajuste de inventário (ação `ajuste`) e o detalhe do ajuste.
 * D-PROD-271: o "Editar" do detalhe da entrada ou da saída (com a ação e o fuso da fazenda) fecha o detalhe e abre a
 * janela "Novo movimento" em modo edição; salvar (ou cancelar) volta ao detalhe, já com a versão nova. O ajuste não
 * tem edição (só o estorno integral, no detalhe dele).
 * D-PROD-285: o "Novo movimento" (e a edição) deixou de ser janela: é o REGISTRO desta tela Base1 (tela cheia, com o
 * cabeçalho do registro e o ✕/✓ da barra, como os outros cadastros Base1). Fechar (ou lançar) volta para a lista.
 * D-PROD-273 (fatia 2): o movimento excluído e o estorno dele somem da lista (o servidor tira o par, com a paginação
 * certa); o filtro "Mostrar excluídos" (desligado por padrão) os traz de volta, com a etiqueta "Excluído" no original e
 * "exclusão" no estorno. O saldo de cada movimento ativo vem do servidor já sem os excluídos.
 * D-PROD-382: o ⚡ da linha de uma entrada ou saída do estoque tem "Editar", "Duplicar" e "Excluir" (o ajuste, só
 * "Excluir"), cada um com a ação da tela que o servidor exige; movimento de outra origem só tem "Ver detalhes" (ele se
 * corrige no lançamento de origem). "Duplicar" também está no detalhe da entrada e da saída. Os botões Editar,
 * Duplicar e Excluir da barra de cima (os dos cadastros Base1) fazem o mesmo no movimento selecionado.
 * @param {{ empresaId: string|null, aba: string, onAba: (a: any) => void, podeLancar?: boolean, podeSaida?: boolean, podeAjuste?: boolean,
 *   inicial?: { produto: { id: string, nome: string }|null, deposito: { id: string, nome: string }|null } | null }} props
 *   `podeLancar` é a ação `entrada`; `podeSaida`, a ação `saida`; `podeAjuste`, a ação `ajuste`.
 */
export default function MovimentosEstoque({ empresaId, aba, onAba, podeLancar = false, podeSaida = false, podeAjuste = false, inicial = null }) {
  const queryClient = useQueryClient();
  const podeAlgum = podeLancar || podeSaida || podeAjuste;
  const [lancando, setLancando] = useState(false);
  const [entradaAberta, setEntradaAberta] = useState(/** @type {{ id: string, numero: string } | null} */ (null));
  const [saidaAberta, setSaidaAberta] = useState(/** @type {{ id: string, numero: string } | null} */ (null));
  const [ajusteAberto, setAjusteAberto] = useState(/** @type {{ id: string, numero: string } | null} */ (null));
  const [editando, setEditando] = useState(/** @type {{ tipo: 'entrada'|'saida'|'transferencia', documento: any } | null} */ (null));
  // D-PROD-382: "Duplicar" abre o Novo movimento com os dados do documento copiado (um movimento NOVO).
  const [copiando, setCopiando] = useState(/** @type {{ tipo: 'entrada'|'saida'|'transferencia', documento: any } | null} */ (null));
  // D-PROD-417: a transferência entre depósitos que o ⚡ (ou a barra) mandou excluir; o diálogo é o mesmo do mapa.
  const [transferenciaExcluindo, setTransferenciaExcluindo] = useState(/** @type {any} */ (null));
  const [grupoExcluindo, setGrupoExcluindo] = useState(/** @type {any} */ (null));
  const { pode: podeExcluirTransferencia, escopo: escopoDoUsuario } = usePodeCancelarLancamentosEstoque();
  // Fuso da FAZENDA (o "hoje" do lançamento): o mesmo resumo de empresas do Layout.
  const empresasQuery = useQuery({ queryKey: ["empresas"], queryFn: () => listEmpresas(), enabled: Boolean(empresaId) && podeAlgum, staleTime: 5 * 60 * 1000, refetchOnWindowFocus: false });
  const fuso = useMemo(() => {
    const empresa = (Array.isArray(empresasQuery.data) ? empresasQuery.data : []).find((e) => String(e?.id) === String(empresaId));
    return typeof empresa?.fuso_horario === "string" && empresa.fuso_horario ? empresa.fuso_horario : null;
  }, [empresasQuery.data, empresaId]);
  const hoje = hojeNoFuso(fuso);
  const semFuso = podeAlgum && Boolean(empresaId) && empresasQuery.isSuccess && !fuso;
  const [produto, setProduto] = useState(/** @type {{ id: string, nome: string }|null} */ (inicial?.produto ?? null));
  const [depositoId, setDepositoId] = useState(inicial?.deposito?.id ?? "");
  const [origem, setOrigem] = useState("");
  const [tipo, setTipo] = useState("");
  const [de, setDe] = useState("");
  const [ate, setAte] = useState("");
  // D-PROD-273 (fatia 2): o par excluído some da lista (o servidor tira); "Mostrar excluídos" o traz, marcado.
  const [excluidos, setExcluidos] = useState("");
  const mostrarExcluidos = excluidos === "sim";
  const [aberto, setAberto] = useState(/** @type {any} */ (null));
  // D-PROD-418: a lista por DOCUMENTO (padrão; a seta abre os produtos) ou por produto (o kardex linha a linha).
  const [visao, setVisaoState] = useState(() => {
    try {
      return window.localStorage.getItem(CHAVE_VISAO) === "produto" ? "produto" : "documento";
    } catch {
      return "documento";
    }
  });
  const setVisao = useCallback((/** @type {string} */ v) => {
    const nova = v === "produto" ? "produto" : "documento";
    setVisaoState(nova);
    try {
      window.localStorage.setItem(CHAVE_VISAO, nova);
    } catch {
      /* sem armazenamento: vale só nesta visita */
    }
  }, []);
  const porDocumento = visao === "documento";
  const periodoInvertido = Boolean(ehDia(de) && ehDia(ate) && de > ate);

  const produtosQuery = useQuery({ queryKey: ["estoque", "filtro-produtos", empresaId], queryFn: () => listarProdutosDoFiltro(empresaId), staleTime: 60 * 1000, enabled: Boolean(empresaId) });
  const depositosQuery = useQuery({ queryKey: ["estoque", "filtro-depositos"], queryFn: () => listarDepositosDoFiltro(), staleTime: 60 * 1000, enabled: Boolean(empresaId) });
  const produtos = produtosQuery.data ?? [];
  const depositos = depositosQuery.data ?? [];
  // O depósito vindo do Saldo pode não estar nas primeiras opções: o rótulo dele já é conhecido.
  const depositosComAtual = useMemo(() => {
    if (!depositoId || depositos.some((d) => d.id === depositoId)) return depositos;
    const nome = inicial?.deposito?.id === depositoId ? inicial.deposito.nome : depositoId;
    return [{ id: depositoId, nome }, ...depositos];
  }, [depositos, depositoId, inicial]);
  // Com produto escolhido, o filtro de depósito mostra só os depósitos com registro dele, mesmo com saldo zero
  // (src/lib/depositosDoProduto.js); sem produto, todos. O depósito já filtrado continua na lista.
  const produtoDoFiltro = useMemo(() => (produto ? produtos.find((p) => p.id === produto.id) ?? produto : null), [produtos, produto]);
  const depositosDoFiltroAtual = useMemo(() => depositosDoFiltro(depositosComAtual, produtoDoFiltro, { manter: depositoId || null }), [depositosComAtual, produtoDoFiltro, depositoId]);

  const fetchPage = useCallback(
    ({ limit, cursor, q }) =>
      (porDocumento ? listarDocumentosEstoque : listarMovimentosEstoque)(empresaId, {
        limit,
        cursor,
        q,
        produtoId: produto?.id ?? null,
        localId: depositoId || null,
        origem: origem || null,
        tipo: tipo || null,
        dataDe: ehDia(de) ? de : null,
        dataAte: ehDia(ate) ? ate : null,
        incluirExcluidos: mostrarExcluidos,
      }),
    [porDocumento, empresaId, produto, depositoId, origem, tipo, de, ate, mostrarExcluidos],
  );

  const controller = useCadastroBase1Controller({
    storageKey: porDocumento ? DOCUMENTOS_ESTOQUE_STORAGE_KEY : MOVIMENTOS_ESTOQUE_STORAGE_KEY,
    columnIds: porDocumento ? DOCUMENTOS_ESTOQUE_CAMPOS_CARD : MOVIMENTOS_ESTOQUE_CAMPOS_CARD,
    listEnabled: Boolean(empresaId) && !periodoInvertido,
    queryKey: ["estoque", porDocumento ? "documentos" : "movimentos", empresaId, produto?.id ?? null, depositoId, origem, tipo, de, ate, mostrarExcluidos],
    fetchPage,
    duplicateLabelField: "numero",
    searchPlaceholder: t("inventory.buscarMovimentos", "Buscar movimentos…"),
    exportFileName: "estoque-movimentos.csv",
    exportColumns: porDocumento ? DOCUMENTOS_ESTOQUE_COLUNAS.filter((c) => c.id !== "abrir") : MOVIMENTOS_ESTOQUE_COLUNAS,
    getExportFieldValue: porDocumento ? valorDoCampoDocumento : valorDoCampoMovimento,
    getRecordTitle: (item) => (item?.id ? t("inventory.movimentoN", "Movimento nº {{numero}}", { numero: item.numero ?? "" }) : t("inventory.movimento", "Movimento")),
    getRecordCode: (item) => (item?.numero ? String(item.numero) : undefined),
    getSearchHaystack: (item) => (porDocumento ? textoBuscaDocumento(item) : textoBuscaMovimento(item)),
    mapSearchSuggestion: (item) => ({
      id: String(item.id),
      label: `Nº ${item.numero ?? ""} — ${porDocumento ? produtosDoDocumento(item) : item.produto_nome ?? ""}`,
      secondary: porDocumento ? rotuloDoDocumento(item) : rotuloDoMovimento(item),
    }),
    matchRowId: (item, id) => String(item.id) === String(id),
    getRowId: (item) => String(item.id),
    findRowById: (rows, id) => rows.find((r) => String(r.id) === String(id)),
    onSubmitRecord: NO_OP,
    onRequestDeleteMutation: NO_OP,
  });

  /**
   * D-PROD-382: abre o documento (entrada ou saída) no modo pedido. "Editar" e "Duplicar" leem o detalhe completo (o
   * mesmo do detalhe do documento) e vão direto para a tela do movimento; sem o detalhe, ou com o documento já
   * excluído, abre o detalhe dele (que mostra a situação e o erro).
   * D-PROD-417: a transferência usa a própria linha (não há detalhe a buscar): "Excluir" abre o diálogo do mapa.
   * @param {{ tipo: 'entrada'|'saida'|'ajuste'|'transferencia', id: string }} doc @param {'editar'|'duplicar'|'excluir'} acao @param {string} numero @param {any} [linha]
   */
  const abrirDocumento = async (doc, acao, numero, linha = null) => {
    if (doc.tipo === "transferencia") {
      if (!linha) return undefined;
      // D-PROD-421: a transferência de vários produtos sai inteira (janela própria); a de um produto, pelo diálogo do mapa.
      if (acao === "excluir" && linha.transferencia_grupo_id) return setGrupoExcluindo(linha);
      if (acao === "excluir") return setTransferenciaExcluindo({ ...linha, numero_movimentacao: linha.numero, unidade_medida: linha.unidade });
      return acao === "duplicar" ? setCopiando({ tipo: "transferencia", documento: linha }) : setEditando({ tipo: "transferencia", documento: linha });
    }
    /** @param {string} [modo] */
    const abrirJanela = (modo) => {
      const alvo = { id: doc.id, numero, ...(modo ? { acao: modo } : {}) };
      if (doc.tipo === "saida") setSaidaAberta(alvo);
      else if (doc.tipo === "ajuste") setAjusteAberto(alvo);
      else setEntradaAberta(alvo);
    };
    if (acao === "excluir" || doc.tipo === "ajuste" || !empresaId) return abrirJanela(acao === "excluir" ? "excluir" : undefined);
    try {
      const detalhe = doc.tipo === "saida"
        ? await queryClient.fetchQuery({ queryKey: chaveDetalheSaida(empresaId, doc.id), queryFn: () => detalharSaidaEstoque(empresaId, doc.id), staleTime: 15 * 1000 })
        : await queryClient.fetchQuery({ queryKey: chaveDetalheEntrada(empresaId, doc.id), queryFn: () => detalharEntradaEstoque(empresaId, doc.id), staleTime: 15 * 1000 });
      if (acao === "duplicar") return setCopiando({ tipo: doc.tipo, documento: detalhe });
      if (/** @type {any} */ (detalhe)?.status !== "CONFIRMADA") return abrirJanela();
      return setEditando({ tipo: doc.tipo, documento: detalhe });
    } catch {
      return abrirJanela();
    }
  };

  /** A ação da tela que o documento exige (`entrada`, `saida` ou `ajuste`). @param {{ tipo: string } | null} doc */
  const podeNoDocumento = (doc) => (doc ? (doc.tipo === "entrada" ? podeLancar : doc.tipo === "saida" ? podeSaida : doc.tipo === "transferencia" ? podeLancar || podeExcluirTransferencia : podeAjuste) : false);
  /**
   * D-PROD-417: na transferência, lançar (Duplicar) pede a ação `entrada`; excluir pede a permissão de excluir
   * lançamentos do estoque; editar (excluir a antiga e lançar a nova) pede as duas.
   * @param {{ tipo: string } | null} doc @param {'editar'|'duplicar'|'excluir'} acao
   */
  const podeAcao = (doc, acao) => {
    if (!doc || doc.tipo !== "transferencia") return podeNoDocumento(doc);
    if (acao === "duplicar") return podeLancar;
    return acao === "excluir" ? podeExcluirTransferencia : podeLancar && podeExcluirTransferencia;
  };

  /**
   * D-PROD-382: os botões Editar, Duplicar e Excluir da barra de cima (padrão dos cadastros Base1) agem no movimento
   * selecionado, pelo mesmo caminho do ⚡ da linha. Quando o movimento não aceita a ação, diz o porquê.
   * @param {'editar'|'duplicar'|'excluir'} acao
   */
  const agirNaSelecao = (acao) => {
    const ids = controller.chrome.selectedIds;
    if (ids.length !== 1) {
      toast.info(ids.length ? t("inventory.selecioneUmMovimentoPorVez", "Selecione um movimento por vez.") : t("inventory.selecioneUmMovimento", "Selecione um movimento."));
      return false;
    }
    const linha = controller.visibleRows.find((/** @type {any} */ r) => String(r.id) === String(ids[0]));
    const doc = documentoDaLinha(linha);
    if (!doc) {
      toast.info(t("inventory.esteMovimentoVemDeOutroLancamentoAtividade", "Este movimento vem de outro lançamento (atividade, cocho, financeiro ou abastecimento): corrija ou exclua por lá. Veja a origem em \"Ver detalhes\"."));
      return false;
    }
    if (!podeAcao(doc, acao)) {
      toast.error(t("inventory.voceNaoTemPermissaoParaEstaAcao", "Você não tem permissão para esta ação neste movimento."));
      return false;
    }
    if (acao !== "excluir" && doc.tipo === "ajuste") {
      toast.info(t("inventory.oAjusteDeInventarioNaoTemEdicao", "O ajuste de inventário não tem edição nem cópia: só exclusão."));
      return false;
    }
    if (acao !== "excluir" && !fuso) {
      toast.info(t("inventory.configureOFusoHorarioDaFazendaEmpresa2", "Configure o fuso horário da fazenda (Empresa) para editar ou duplicar movimentos."));
      return false;
    }
    void abrirDocumento(doc, acao, String(linha?.numero ?? ""), linha);
    return true;
  };

  /**
   * D-PROD-418: "Ver detalhes" (e os dois cliques) de uma linha. Na lista por documento, a entrada, a saída e o ajuste
   * abrem o próprio documento; a transferência e o movimento avulso abrem o detalhe do movimento.
   * @param {any} linha
   */
  const verDetalhes = (linha) => {
    if (!porDocumento) return setAberto(linha);
    const doc = { id: String(linha.lancamento_origem_id ?? ""), numero: String(linha.numero ?? "") };
    if (linha.tipo_documento === "entrada" && doc.id) return setEntradaAberta(doc);
    if (linha.tipo_documento === "saida" && doc.id) return setSaidaAberta(doc);
    if (linha.tipo_documento === "ajuste" && doc.id) return setAjusteAberto(doc);
    return setAberto({ ...linha, id: String(linha.movimento_id || linha.id) });
  };

  // D-PROD-771: o movimento tocado na janela Vínculos abre no detalhe dele, sem depender dos filtros da lista.
  const pedidoDosVinculos = usePedidoDeRegistro(TIPOS_DO_MOVIMENTO);
  useEffect(() => {
    if (!pedidoDosVinculos) return;
    const doc = { id: pedidoDosVinculos.id, numero: pedidoDosVinculos.numero ?? "" };
    if (pedidoDosVinculos.tipo === "EntradaEstoque") setEntradaAberta(doc);
    else if (pedidoDosVinculos.tipo === "SaidaEstoque") setSaidaAberta(doc);
    else if (pedidoDosVinculos.tipo === "AjusteEstoque") setAjusteAberto(doc);
    else setAberto(doc);
    registroAtendido(pedidoDosVinculos);
  }, [pedidoDosVinculos]);

  /** O ⚡ da linha (grade e cards). @param {any} linha */
  const renderAcoesDaLinha = (linha) => {
    const doc = documentoDaLinha(linha);
    const pode = podeNoDocumento(doc);
    const numero = String(linha.numero ?? "");
    const acoes = [];
    if (doc && pode) {
      // Editar e Duplicar usam a tela do movimento, que precisa do fuso da fazenda (o "hoje"); o ajuste só se exclui.
      if (doc.tipo !== "ajuste" && fuso) {
        if (podeAcao(doc, "editar")) acoes.push({ key: "editar", label: t("common.editar", "Editar"), onSelect: () => void abrirDocumento(doc, "editar", numero, linha) });
        if (podeAcao(doc, "duplicar")) acoes.push({ key: "duplicar", label: t("common.duplicar", "Duplicar"), onSelect: () => void abrirDocumento(doc, "duplicar", numero, linha) });
      }
      const alvo = vinculosDoMovimento(linha);
      if (alvo) acoes.push({ key: "vinculos", label: t("common.vinculos", "Vínculos"), onSelect: () => abrirVinculos(alvo) });
      if (podeAcao(doc, "excluir")) acoes.push({ key: "excluir", label: t("common.excluir", "Excluir"), danger: true, onSelect: () => void abrirDocumento(doc, "excluir", numero, linha) });
    }
    return (
      <B1MenuAcoesDaLinha
        rotulo={t("inventory.acoesDoMovimentoN", "Ações do movimento nº {{numero}}", { numero: linha.numero })}
        titulo={`Nº ${linha.numero} · ${porDocumento ? produtosDoDocumento(linha) : linha.produto_nome ?? ""}`}
        subtitulo={porDocumento ? rotuloDoDocumento(linha) : rotuloDoMovimento(linha)}
        grupos={acoes.length ? [[{ key: "detalhes", label: t("inventory.verDetalhes", "Ver detalhes"), onSelect: () => verDetalhes(linha) }], acoes] : [[{ key: "detalhes", label: t("inventory.verDetalhes", "Ver detalhes"), onSelect: () => verDetalhes(linha) }]]}
        testId={`movimento-acoes-${linha.id}`}
      />
    );
  };

  const filtrosDaTela = useMemo(
    () => /** @type {import("@/components/cadastro/base1/FiltrosRapidos").FiltroDaTela[]} */ ([
      {
        id: "produto",
        rotulo: t("inventory.produto", "Produto"),
        nome: t("inventory.filtrarPorProduto", "Filtrar por produto"),
        opcoes: opcoesDeProduto(produtos, produto),
        valor: produto?.id ?? "",
        padrao: "",
        coluna: "produto",
        onChange: (/** @type {string} */ id) => {
          const novo = id ? produtos.find((p) => p.id === id) ?? null : null;
          setProduto(id ? { id, nome: (novo ?? produto)?.nome ?? "" } : null);
          // Trocar o produto tira o depósito filtrado que não tem registro dele.
          if (novo && depositoId && !depositoValeParaProduto(depositoId, novo)) setDepositoId("");
        },
      },
      { id: "deposito", rotulo: t("inventory.deposito", "Depósito"), nome: t("inventory.filtrarPorDeposito", "Filtrar por depósito"), opcoes: opcoesDeDeposito(depositosDoFiltroAtual), valor: depositoId, padrao: "", onChange: setDepositoId, coluna: "deposito" },
      { id: "origem", rotulo: t("inventory.origem2", "Origem"), nome: t("inventory.filtrarPorOrigem", "Filtrar por origem"), opcoes: OPCOES_ORIGEM, valor: origem, padrao: "", onChange: setOrigem, coluna: "origem" },
      { id: "tipo", rotulo: t("inventory.tipo", "Tipo"), nome: t("inventory.filtrarPorTipo", "Filtrar por tipo"), opcoes: OPCOES_TIPO, valor: tipo, padrao: "", onChange: setTipo, coluna: "tipo" },
      {
        id: "periodo",
        tipo: /** @type {const} */ ("periodo"),
        rotulo: t("inventory.data", "Data"),
        nome: t("inventory.filtrarPorData", "Filtrar por data"),
        de,
        ate,
        coluna: "data",
        testId: "estoque-filtro-data",
        // D-PROD-567: os atalhos "Hoje"/"Este mês" no dia da fazenda.
        hoje,
        onChange: (/** @type {{ de: string, ate: string }} */ p) => {
          setDe(p.de);
          setAte(p.ate);
        },
      },
      // D-PROD-418: por documento (a seta abre os produtos) ou por produto (linha a linha, com o saldo).
      { id: "visao", rotulo: t("inventory.ver", "Ver"), nome: t("inventory.verPorDocumentoOuPorProduto", "Ver por documento ou por produto"), opcoes: OPCOES_VISAO, valor: visao, padrao: "documento", onChange: setVisao, ocultarPadrao: false },
      { id: "excluidos", rotulo: t("inventory.mostrarExcluidos", "Mostrar excluídos"), nome: t("inventory.mostrarExcluidos", "Mostrar excluídos"), opcoes: OPCOES_EXCLUIDOS, valor: excluidos, padrao: "", onChange: setExcluidos, ocultarPadrao: true },
    ]),
    [produtos, produto, depositosDoFiltroAtual, depositoId, origem, tipo, de, ate, excluidos, visao, setVisao, hoje],
  );

  const listErrorMessage = useMemo(
    () => getApiErrorMessage(controller.listaQueryError, t("inventory.naoFoiPossivelCarregarOsMovimentosDo", "Não foi possível carregar os movimentos do estoque. Verifique sua conexão e tente novamente.")),
    [controller.listaQueryError],
  );

  // D-PROD-285: a tela do movimento é o registro da CadastroBase1Screen (estado da página, sem rota nova).
  const [enviandoTela, setEnviandoTela] = useState(false);
  const telaAberta = Boolean(empresaId) && ((lancando && podeAlgum) || Boolean(editando) || Boolean(copiando));
  const fecharTela = () => {
    if (enviandoTela) return;
    if (editando) {
      // Cancelar a edição volta ao detalhe do documento.
      const { tipo: tipoEditado, documento } = editando;
      setEditando(null);
      if (tipoEditado === "transferencia") return; // a transferência não tem janela de detalhe própria
      const doc = { id: String(documento.id), numero: String(documento.numero ?? "") };
      if (tipoEditado === "saida") setSaidaAberta(doc);
      else setEntradaAberta(doc);
    } else if (copiando) setCopiando(null);
    else setLancando(false);
  };
  // D-PROD-567: o ✕ da barra pede à tela que feche (em Motivos volta ao movimento; preenchida, pergunta antes).
  const pedidoDeFecharTela = useRef(/** @type {null | (() => void)} */ (null));
  const cancelarTela = () => (pedidoDeFecharTela.current ? pedidoDeFecharTela.current() : fecharTela());
  const controllerDaTela = telaAberta
    ? {
        ...controller,
        saving: enviandoTela,
        showForm: true,
        isEditing: true,
        detailTitle: tituloDoMovimento(editando, copiando),
        editingItem: null,
        recordNavRows: [],
        recordIndex: 0,
        cancelForm: cancelarTela,
        perguntaAoCancelar: true,
        onViewModeChange: (/** @type {any} */ modo) => {
          if (enviandoTela) return;
          fecharTela();
          controller.onViewModeChange(modo);
        },
        openNew: () => setLancando(true),
      }
    : {
        ...controller,
        saving: false,
        openNew: () => setLancando(true),
        handleEditSelected: () => agirNaSelecao("editar"),
        handleDuplicateSelected: () => void agirNaSelecao("duplicar"),
        handleDeleteSelected: () => void agirNaSelecao("excluir"),
      };

  const aoLancar = async (/** @type {{ tipo: string, entrada?: any, saida?: any, ajuste?: any, editada?: boolean }} */ r) => {
    setLancando(false);
    setEditando(null);
    setCopiando(null);
    await invalidarEstoque(queryClient, empresaId);
    // D-PROD-724: o que o servidor avisou ao gravar (documento parecido, quantidade diferente) e a conta gerada junto.
    const documento = r?.entrada ?? r?.saida ?? null;
    const gerado = documento?.lancamento_gerado ?? null;
    if (gerado?.id) {
      queryClient.invalidateQueries({ queryKey: ["lancamentos-financeiros-gestao"] });
      toast.success((r?.saida ? t("inventory.contaAReceberNGerada", "Conta a receber nº {{numero}} gerada.", { numero: gerado.numero ?? "—" }) : t("inventory.contaAPagarNGerada", "Conta a pagar nº {{numero}} gerada.", { numero: gerado.numero ?? "—" })));
    }
    for (const a of mensagensDosAvisos(documento?.avisos, { itens: documento?.itens })) toast.warning(a.titulo, { description: a.texto });
    // Edição: o detalhe reabre já com a versão nova (a resposta do PATCH é o detalhe completo).
    if (r?.editada && r.entrada?.id) queryClient.setQueryData(chaveDetalheEntrada(empresaId, String(r.entrada.id)), r.entrada);
    if (r?.editada && r.saida?.id) queryClient.setQueryData(chaveDetalheSaida(empresaId, String(r.saida.id)), r.saida);
    if (r?.entrada?.id) setEntradaAberta({ id: String(r.entrada.id), numero: String(r.entrada.numero ?? "") });
    if (r?.saida?.id) setSaidaAberta({ id: String(r.saida.id), numero: String(r.saida.numero ?? "") });
    if (r?.ajuste?.id) setAjusteAberto({ id: String(r.ajuste.id), numero: String(r.ajuste.numero ?? "") });
  };

  return (
    // Os botões seguem a regra EXATA do servidor (as ações `entrada`, `saida` e `ajuste`): a heurística de texto do Layout não se aplica.
    <AreaPermissaoExplicita>
    <FiltrosDaTelaContext.Provider value={filtrosDaTela}>
      <CadastroBase1Screen
        permissaoExplicita
        vinculos={vinculosDoMovimento}
        workspaceTitle={t("common.estoque", "Estoque")}
        searchPlaceholder={t("inventory.buscarMovimentos", "Buscar movimentos…")}
        createLabel={t("inventory.novoMovimento", "Novo movimento")}
        columnsForCardsToolbar={MOVIMENTOS_ESTOQUE_COLUNAS}
        controller={controllerDaTela}
        formId={FORMULARIO_NOVO_MOVIMENTO_ID}
        listErrorMessage={listErrorMessage}
        listBanner={
          telaAberta ? null : (
          <>
            <AbasEstoque aba={aba} onChange={onAba} />
            {semFuso ? <AvisoGestao testId="movimento-sem-fuso">{t("inventory.configureOFusoHorarioDaFazendaEmpresa", "Configure o fuso horário da fazenda (Empresa) para lançar movimentos.")}</AvisoGestao> : null}
          </>
          )
        }
        showCreate={Boolean(empresaId) && podeAlgum && Boolean(fuso)}
        showEdit={Boolean(empresaId) && podeAlgum}
        showDuplicate={Boolean(empresaId) && podeAlgum}
        showDelete={Boolean(empresaId) && podeAlgum}
        deleteDialog={{ title: "", descriptionOne: "", descriptionMany: () => "" }}
        recordForm={
          telaAberta && empresaId ? (
            <TelaNovoMovimentoEstoque
              key={editando ? `editar-${editando.tipo}-${editando.documento?.id}` : copiando ? `copia-${copiando.tipo}-${copiando.documento?.id}` : "novo"}
              edicao={editando}
              copia={copiando}
              empresaId={empresaId}
              hoje={hoje}
              podeEntrada={podeLancar}
              podeSaida={podeSaida}
              podeAjuste={editando || copiando ? false : podeAjuste}
              onFechar={fecharTela}
              onEnviando={setEnviandoTela}
              onLancado={aoLancar}
              pedidoDeFecharRef={pedidoDeFecharTela}
            />
          ) : null
        }
        listSlot={
          porDocumento ? (
            <TabelaDocumentosEstoque
              rows={controller.visibleRows}
              emptyText={empresaId ? t("inventory.nenhumMovimentoEncontradoComEstesFiltros", "Nenhum movimento encontrado com estes filtros.") : t("common.selecioneUmaFazenda", "Selecione uma fazenda")}
              onOpen={verDetalhes}
              renderAcoesDaLinha={renderAcoesDaLinha}
              isLoading={controller.isLoading}
              showConfigColunas={controller.showConfigColunas}
              setShowConfigColunas={controller.setShowConfigColunas}
              matchesSearch={controller.matchesSearch}
              resetFiltersKey={controller.chrome.resetFiltersKey}
              onSelectionChange={controller.chrome.onSelectionChange}
              onFiltersActiveChange={controller.chrome.setFiltersActive}
              viewMode={controller.chrome.viewMode === "cards" ? "cards" : "table"}
              cardFields={controller.cardsPrefs.cardFields}
              cardsPerRow={controller.cardsPrefs.cardsPerRow}
              configureColumnsAnchorRef={controller.configureColumnsAnchorRef}
            />
          ) : (
          <TabelaMovimentosEstoque
            rows={controller.visibleRows}
            emptyText={empresaId ? t("inventory.nenhumMovimentoEncontradoComEstesFiltros", "Nenhum movimento encontrado com estes filtros.") : t("common.selecioneUmaFazenda", "Selecione uma fazenda")}
            onOpen={setAberto}
            renderAcoesDaLinha={renderAcoesDaLinha}
            isLoading={controller.isLoading}
            showConfigColunas={controller.showConfigColunas}
            setShowConfigColunas={controller.setShowConfigColunas}
            matchesSearch={controller.matchesSearch}
            resetFiltersKey={controller.chrome.resetFiltersKey}
            onSelectionChange={controller.chrome.onSelectionChange}
            onFiltersActiveChange={controller.chrome.setFiltersActive}
            viewMode={controller.chrome.viewMode === "cards" ? "cards" : "table"}
            cardFields={controller.cardsPrefs.cardFields}
            cardsPerRow={controller.cardsPrefs.cardsPerRow}
            configureColumnsAnchorRef={controller.configureColumnsAnchorRef}
          />
          )
        }
      />
      <JanelaMovimentoEstoque
        movimento={aberto}
        empresaId={empresaId}
        onFechar={() => setAberto(null)}
        onAbrirEntrada={(/** @type {{ id: string, numero: string }} */ doc) => {
          setAberto(null);
          setEntradaAberta({ id: String(doc.id), numero: String(doc.numero ?? "") });
        }}
        onAbrirSaida={(/** @type {{ id: string, numero: string }} */ doc) => {
          setAberto(null);
          setSaidaAberta({ id: String(doc.id), numero: String(doc.numero ?? "") });
        }}
        onAbrirAjuste={(/** @type {{ id: string, numero: string }} */ doc) => {
          setAberto(null);
          setAjusteAberto({ id: String(doc.id), numero: String(doc.numero ?? "") });
        }}
      />
    </FiltrosDaTelaContext.Provider>
    <JanelaEntradaEstoque
      entrada={entradaAberta}
      empresaId={empresaId}
      podeLancar={podeLancar}
      onFechar={() => setEntradaAberta(null)}
      onEditar={fuso ? (/** @type {any} */ detalhe) => {
        setEntradaAberta(null);
        setEditando({ tipo: "entrada", documento: detalhe });
      } : undefined}
      onDuplicar={fuso ? (/** @type {any} */ detalhe) => {
        setEntradaAberta(null);
        setCopiando({ tipo: "entrada", documento: detalhe });
      } : undefined}
    />
    <JanelaSaidaEstoque
      saida={saidaAberta}
      empresaId={empresaId}
      podeSaida={podeSaida}
      onFechar={() => setSaidaAberta(null)}
      onEditar={fuso ? (/** @type {any} */ detalhe) => {
        setSaidaAberta(null);
        setEditando({ tipo: "saida", documento: detalhe });
      } : undefined}
      onDuplicar={fuso ? (/** @type {any} */ detalhe) => {
        setSaidaAberta(null);
        setCopiando({ tipo: "saida", documento: detalhe });
      } : undefined}
    />
    {grupoExcluindo && empresaId ? (
      <JanelaExcluirTransferenciaGrupo
        documento={grupoExcluindo}
        empresaId={empresaId}
        onFechar={() => setGrupoExcluindo(null)}
        onExcluido={() => void invalidarEstoque(queryClient, empresaId)}
      />
    ) : null}
    {transferenciaExcluindo && empresaId ? (
      <CancelarTransferenciaDeposito
        key={`excluir-transferencia-${transferenciaExcluindo.id}`}
        movimento={transferenciaExcluindo}
        empresaId={empresaId}
        escopo={escopoDoUsuario}
        semGatilho
        onCancelado={() => void invalidarEstoque(queryClient, empresaId)}
        onFechado={() => setTransferenciaExcluindo(null)}
      />
    ) : null}
    <JanelaAjusteEstoque ajuste={ajusteAberto} empresaId={empresaId} podeAjuste={podeAjuste} onFechar={() => setAjusteAberto(null)} />
    </AreaPermissaoExplicita>
  );
}
