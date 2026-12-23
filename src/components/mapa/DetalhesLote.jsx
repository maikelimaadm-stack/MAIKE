import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { areaPorId } from "@/domain/lotes/movimentacaoLote";
import { getCurrentUser } from "@/services/sessionService";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { aposEscritaNoRebanho } from "./invalidarCachesMapa";
import { getMapaCachedData, refreshMapaCacheEntry } from "@/services/mapaCacheService";
import { toast } from "sonner";
import AcoesDoLote from "./AcoesDoLote";
import FormularioMovimentacaoLote from "../lotes/FormularioMovimentacaoLote";
import FormularioMorte from "../lotes/FormularioMorte";
import FormularioNascimento from "../lotes/FormularioNascimento";
import FormularioAbate from "../lotes/FormularioAbate";
import FormularioMudancaCategoria from "../lotes/FormularioMudancaCategoria";
import FormularioPesagem from "../lotes/FormularioPesagem";
import HistoricoMovimentacoes from "../lotes/HistoricoMovimentacoes";
import HistoricoSuplementacaoLote from "../suplementacao/HistoricoSuplementacaoLote";
import EditarInformacaoPosicaoForm from "../lotes/EditarInformacaoPosicaoForm";
import IdentificadorGrupoForm from "../lotes/IdentificadorGrupoForm";
import RenomearLoteForm from "../lotes/RenomearLoteForm";
import { LancLoteDialogo } from "../lotes/LancamentoLoteUi";
import PainelPasto from "./detalhes-lote/PainelPasto";
import { montarModeloDetalhes } from "@/components/mapa/detalhes-lote/catalogo";
import { escopoValido } from "@/components/mapa/detalhes-lote/preferencias";
// Mantido aqui: é o ponto de carga do CSS da casca `.mk-dl8` (Resumo do Rebanho);
// tirá-lo mudaria a ordem da cascata daquele painel.
import "@/styles/mk-detalhes-lote.css";
import { IconeEditarInformacao, IconeHistoricoMovimentacao, IconeHistoricoSuplementacao, IconeMorte, IconeMoverAnimais, IconeMudarCategoria, IconeNascimento, IconePesar, IconeSaida } from "@/components/mapa/IconesManejo";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { corpoNascimento, corpoPesagem, corpoMudancaCategoria, corpoBaixa, corpoTransferenciaLedger, ehPosicaoDoLedger, ehGrupoPastoCategoria } from "@/domain/lotes/manejoRebanho";
import { registrarComandoDoRebanho, mensagemDeGuardadoNoAparelho, tomDoGuardadoNoAparelho, mensagemDaTransferenciaLedger, codigoDoErro, MENSAGENS_MANEJO_REBANHO } from "@/services/manejoRebanhoService";
import { listarLotesOperacionais, registrarLoteOperacional } from "@/services/loteManejoService";
import { aplicarNomesDeLotesOperacionais, loteDaPosicao, normalizarVisualizacaoRebanho } from "@/domain/rebanho/loteOperacional";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { nomeDoGrupo } from "@/domain/rebanho/nomeDoGrupo";
import { useHojeDaFazenda } from "@/components/lotes/hojeDaFazenda";
import { usePlanoDoPasto } from "@/hooks/usePlanoDoPasto";
import { useCacheDoMapa } from "@/hooks/useForragemDaFazenda";
import { t } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

/**
 * Contrato do dono (D-PROD-107): `Lote` é só o cadastro de ENTRADA. O navegador
 * nunca grava efeito de manejo em Lote — nada de PATCH de saldo/área/status,
 * lote derivado ou fallback com várias requisições. Todo manejo do mapa vai pelos
 * comandos do servidor, que só rodam no ledger (o mapa entrega POSIÇÕES). Etapa 3C
 * (D-PROD-413): toda fazenda está no ledger; sem posição na tela (nada a manejar),
 * o manejo é recusado aqui, sem requisição.
 */
const recusarManejoSemLedger = () => {
  toast.error(MENSAGENS_MANEJO_REBANHO.REBANHO_LEDGER_INATIVO);
};

const SEM_DESCANSOS = /** @type {any[]} */ (/** @type {unknown} */ (Object.freeze([])));

/** D-PROD-568 (item 14): o quadro "Identificador" com o ícone da etiqueta (R17), não o do "Editar Informação". */
const IconeDaEtiqueta = ICONE_DA_ACAO.identificador.web;
/** @param {{ className?: string }} props */
const IconeIdentificador = ({ className = "" }) => <IconeDaEtiqueta className={`mk-al__img ${className}`.trim()} aria-hidden="true" focusable="false" />;

/**
 * Detalhes do Lote v12 (D-PROD-218): a casca `PainelPasto` mostra o pasto
 * (abas, telas empilhadas, rodapé); aqui ficam os dados e TODA a orquestração
 * dos manejos (comandos do ledger e os diálogos dos formulários e históricos).
 *
 * `lotes` são as posições do pasto clicado (marcador). Os manejos agem sobre o
 * ALVO que a casca escolhe (lote da tela do lote › marcados › todos): por isso
 * a prop chega como `lotesDoPasto` e `lotes`, abaixo, é o alvo — o código dos
 * manejos continua lendo `lotes`. O modelo e a exibição usam `lotesDoPasto`.
 *
 * D-PROD-430: `apenasMovimentacao` ({ areaDestinoId }) abre SÓ a janela de mover (arrastar e dois toques no mapa), sem
 * o painel do pasto; fechar a janela fecha tudo (`onClose`).
 *
 * @param {{
 *   lotes: any[],
 *   onClose: () => void,
 *   permissions?: Record<string, boolean>,
 *   setorNome?: string,
 *   suplementacao?: null | { pontos: any[], eventos: any[], hoje: any },
 *   onAbrirCocho?: null | ((ponto: any) => void),
 *   apenasMovimentacao?: null | { areaDestinoId?: string|null },
 *   visualizacaoRebanho?: "por_lote" | "por_categoria" | "por_identificador",
 *   posicoesFazenda?: any[] | null,
 * }} props
 */
export default function DetalhesLote({ lotes: lotesDoPasto, onClose, permissions = {}, setorNome = "", suplementacao = null, onAbrirCocho = null, apenasMovimentacao = null, visualizacaoRebanho = "por_lote", posicoesFazenda = null }) {
  /** Alvo dos manejos (ids das posições); `null` = o pasto inteiro. */
  const [alvoIds, setAlvoIds] = useState(/** @type {string[] | null} */ (null));
  const lotes = useMemo(() => {
    if (!alvoIds) return lotesDoPasto;
    const ids = new Set(alvoIds);
    const doAlvo = (lotesDoPasto || []).filter((l) => ids.has(String(l?.id)));
    return doAlvo.length ? doAlvo : lotesDoPasto;
  }, [alvoIds, lotesDoPasto]);
  const aoMudarAlvo = useCallback((/** @type {string[] | null} */ ids) => {
    setAlvoIds((atual) => {
      const novo = ids && ids.length ? ids.map(String) : null;
      const mesmo = (atual || []).join("|") === (novo || []).join("|") && Boolean(atual) === Boolean(novo);
      return mesmo ? atual : novo;
    });
  }, []);
  /** R2E-P1 (D-PROD-107): o mapa entregou POSIÇÕES do ledger (empresa ativada), não Lotes. */
  const modoLedger = (lotes || []).some(ehPosicaoDoLedger);
  const transferenciaEmAndamento = useRef(false);
  /** D-PROD-429: a transferência ficou guardada no aparelho (sem internet). */
  const transferenciaGuardada = useRef(false);
  const motivoDaEsperaRef = useRef(/** @type {string|null} */ (null));
  // PR174-R1 (D-PROD-107): no ledger TODOS os manejos (Morte, Abate, Nascimento,
  // Pesagem, Mudança de Categoria, Transferência) vão pelos mesmos
  // comandos atômicos do servidor, que operam sobre as POSIÇÕES desta área.
  const empresaSelecionadaId = useEmpresaSelecionadaId();
  const [showMovimentacao, setShowMovimentacao] = useState(Boolean(apenasMovimentacao));
  const [showMorte, setShowMorte] = useState(false);
  const [showNascimento, setShowNascimento] = useState(false);
  const [showAbate, setShowAbate] = useState(false);
  const [showMudancaCategoria, setShowMudancaCategoria] = useState(false);
  const [showPesagem, setShowPesagem] = useState(false);
  const [showHistorico, setShowHistorico] = useState(false);
  const [showHistoricoSupl, setShowHistoricoSupl] = useState(false);
  const [showRenomear, setShowRenomear] = useState(false);
  const [showIdentificador, setShowIdentificador] = useState(false);
  const [loteParaRenomear, setLoteParaRenomear] = useState(null);
  /** Chave da transferência do ledger: nasce na 1ª confirmação e morre quando o diálogo Mover fecha. */
  const chaveTransferenciaLedger = useRef(null);
  useEffect(() => {
    if (!showMovimentacao) chaveTransferenciaLedger.current = null;
  }, [showMovimentacao]);
  const [areaDestinoPreSelecionada, setAreaDestinoPreSelecionada] = useState(apenasMovimentacao?.areaDestinoId ?? null);
  const queryClient = useQueryClient();
  const { data: user } = useQuery({ queryKey: ['detalhes-lote-user'], queryFn: () => getCurrentUser(), staleTime: 10 * 60 * 1000 });

  /** Abre o formulário de um manejo; sem posição na tela (nada a manejar), recusa sem requisição. */
  const abrirManejo = (abrir) => {
    if (!modoLedger) {
      recusarManejoSemLedger();
      return;
    }
    abrir(true);
  };

  // D-PROD-430: só a movimentação, mas sem posição para mover: recusa e fecha.
  React.useEffect(() => {
    if (apenasMovimentacao && !modoLedger) {
      recusarManejoSemLedger();
      onClose?.();
    }
    // só ao abrir
  }, []);

  // Listener para abrir movimentação via drag-and-drop
  React.useEffect(() => {
    const handleOpenMovimentacao = (e) => {
      if (!modoLedger) {
        recusarManejoSemLedger();
        return;
      }
      setAreaDestinoPreSelecionada(e?.detail?.areaDestinoId || null);
      setShowMovimentacao(true);
    };

    window.addEventListener('open-movimentacao', handleOpenMovimentacao);
    return () => {
      window.removeEventListener('open-movimentacao', handleOpenMovimentacao);
    };
  }, [modoLedger]);

  // D-PROD-191: o subícone do lote (detalhes e formulários de manejo) vem do código,
  // pela Categoria de Manejo de cada posição (sexo + faixa de idade) — nada de
  // ConfiguracaoIcone. Cache do mapa (aparece offline), como as áreas/lotes, com a
  // MESMA chave do Mapa Geral (`createMapaQuery`): o detalhe usa a lista do marcador e
  // recebe as mesmas invalidações. NÃO bloqueia a abertura: sem ela o subícone sai do
  // texto da categoria oficial (ou o quadrado vazio) até chegar.
  const chaveCategoriasManejo = ['mapa-cache', 'categoriasManejo', empresaSelecionadaId, 'default'];
  const { data: categoriasManejo = [] } = useQuery({
    queryKey: chaveCategoriasManejo,
    queryFn: async () => {
      const cached = await getMapaCachedData('categoriasManejo', empresaSelecionadaId);
      if (navigator.onLine) {
        if (cached?.length) {
          refreshMapaCacheEntry('categoriasManejo', empresaSelecionadaId).then(fresh => {
            if (fresh?.length) queryClient.setQueryData(chaveCategoriasManejo, fresh);
          }).catch(() => {});
          return cached;
        }
        return (await refreshMapaCacheEntry('categoriasManejo', empresaSelecionadaId)) || [];
      }
      return cached || [];
    },
    enabled: !!empresaSelecionadaId,
    staleTime: 5 * 60 * 1000
  });

  const { data: areas = [], isLoading: loadingAreas } = useQuery({
    queryKey: ['mapa-areas', empresaSelecionadaId],
    queryFn: async () => {
      const cached = await getMapaCachedData('areas', empresaSelecionadaId);
      if (navigator.onLine) {
        if (cached?.length) {
          refreshMapaCacheEntry('areas', empresaSelecionadaId).then(fresh => {
            if (fresh?.length) queryClient.setQueryData(['mapa-areas', empresaSelecionadaId], fresh);
          });
          return cached;
        }
        return await refreshMapaCacheEntry('areas', empresaSelecionadaId);
      }
      return cached || [];
    },
    enabled: !!empresaSelecionadaId,
    // Ocupação e saldo da área vêm do rebanho (D-PROD-250): curto, e relê ao voltar à aba.
    staleTime: 15 * 1000,
    refetchOnWindowFocus: true
  });

  const areaAtual = areas.find((a) => a.id === lotesDoPasto[0]?.area_atual_id) || { nome: lotesDoPasto[0]?.area_atual_nome || t("livestock.desconhecida", "Desconhecida") };

  // Buscar todos os lotes ativos na mesma área (para métricas da área)
  const { data: todosLotesNaArea = [], isLoading: loadingLotesArea } = useQuery({
    queryKey: ['mapa-lotes', empresaSelecionadaId],
    queryFn: async () => {
      const cached = await getMapaCachedData('lotes', empresaSelecionadaId);
      if (navigator.onLine) {
        if (cached?.length) {
          refreshMapaCacheEntry('lotes', empresaSelecionadaId).then(fresh => {
            if (fresh?.length) queryClient.setQueryData(['mapa-lotes', empresaSelecionadaId], fresh);
          });
          return cached;
        }
        return await refreshMapaCacheEntry('lotes', empresaSelecionadaId);
      }
      return cached || [];
    },
    enabled: !!empresaSelecionadaId,
    staleTime: 15 * 1000,
    refetchOnWindowFocus: true,
    select: (data) => data.filter(l => l.area_atual_id === lotesDoPasto[0]?.area_atual_id)
  });

  // Movimentações do mapa (pesagens dos lotes, Detalhes do Lote v8). Mesmo
  // padrão das áreas/lotes; NÃO bloqueia o carregamento inicial: sem elas os
  // campos de pesagem ficam "—" até chegarem.
  const { data: movimentacoes = [] } = useQuery({
    queryKey: ['detalhes-lote-movimentacoes', empresaSelecionadaId],
    queryFn: async () => {
      const cached = await getMapaCachedData('movimentacoes', empresaSelecionadaId);
      if (navigator.onLine) {
        if (cached?.length) {
          refreshMapaCacheEntry('movimentacoes', empresaSelecionadaId).then(fresh => {
            if (fresh?.length) queryClient.setQueryData(['detalhes-lote-movimentacoes', empresaSelecionadaId], fresh);
          });
          return cached;
        }
        return (await refreshMapaCacheEntry('movimentacoes', empresaSelecionadaId)) || [];
      }
      return cached || [];
    },
    enabled: !!empresaSelecionadaId,
    // Sempre relê ao abrir (a pesagem recém-registrada tem de aparecer): o queryFn
    // devolve o IndexedDB na hora e a releitura do servidor — a mesma que o
    // 'atualizar-mapa' disparou, se ainda estiver em andamento — substitui em seguida.
    staleTime: 0,
    refetchOnMount: 'always'
  });

  // O descanso do pasto (a mesma leitura do mapa) só faz falta depois que o último lote sai com o painel aberto.
  const pastoVazio = !loadingLotesArea && todosLotesNaArea.length === 0;
  const { data: descansos = SEM_DESCANSOS } = useCacheDoMapa('descansoPastos', empresaSelecionadaId || null, pastoVazio);

  // Aguarda a leitura do cache local (IndexedDB) que é super rápida, para não exibir os dados zerados
  const loadingInicial = (loadingAreas && areas.length === 0) || (loadingLotesArea && todosLotesNaArea.length === 0);

  // Preferências do Detalhes do Lote POR USUÁRIO (fazenda + conta + empresa),
  // como os filtros do Mapa Geral. Sem as três partes, vale o padrão (sem filtro).
  const escopoPreferencias = useMemo(() => {
    const escopo = { clienteId: user?.cliente_id || null, login: user?.login || user?.email || null, empresaId: empresaSelecionadaId || null };
    return escopoValido(escopo) ? escopo : null;
  }, [user?.cliente_id, user?.login, user?.email, empresaSelecionadaId]);

  // MAIKE-UA-FORRAGEM: dias de pastejo e saída prevista do pasto (o mesmo cálculo do painel de Forragem).
  const planoDoPasto = usePlanoDoPasto({ area: areaAtual?.id ? areaAtual : null, lotesDaArea: todosLotesNaArea });
  // D-PROD-458: a capacidade do pasto é a calculada pela forragem (a mesma do plano); a cadastrada fica de referência.
  const capacidadeDoPasto = planoDoPasto?.capacidade ?? null;
  // D-PROD-470 / D-PROD-475: sem capacidade ou com a estimada, o que medir (a próxima entrada do gado).
  const faltaCapacidade = planoDoPasto?.faltaCapacidade ?? null;
  // MAIKE-REBANHO-LOTES-01-R1: lista de lotes operacionais da fazenda (sugestões, conflito e resolução de nome atualizado por ID).
  const { data: lotesOperacionaisResp = null } = useQuery({
    queryKey: ['lotes-operacionais', empresaSelecionadaId],
    queryFn: async () => (await listarLotesOperacionais(empresaSelecionadaId)) ?? { empresa_id: empresaSelecionadaId, itens: [] },
    enabled: Boolean(showRenomear && empresaSelecionadaId && navigator.onLine !== false),
    staleTime: 30 * 1000,
  });
  const lotesOperacionaisExistentes = useMemo(
    () => (Array.isArray(lotesOperacionaisResp?.itens) ? lotesOperacionaisResp.itens : []),
    [lotesOperacionaisResp],
  );
  const lotesDoPastoAtualizados = useMemo(
    () => aplicarNomesDeLotesOperacionais(lotesDoPasto, lotesOperacionaisExistentes),
    [lotesDoPasto, lotesOperacionaisExistentes],
  );
  const todosLotesNaAreaAtualizados = useMemo(
    () => aplicarNomesDeLotesOperacionais(todosLotesNaArea, lotesOperacionaisExistentes),
    [todosLotesNaArea, lotesOperacionaisExistentes],
  );

  // O dia da fazenda, que vira sozinho com o painel aberto (o aparelho pode estar em outro fuso).
  const { hoje } = useHojeDaFazenda(empresaSelecionadaId);
  const modelo = useMemo(
    () => montarModeloDetalhes({ area: areaAtual, lotes: lotesDoPastoAtualizados, lotesDaArea: todosLotesNaAreaAtualizados, movimentacoes, categoriasManejo, hoje, capacidade: capacidadeDoPasto, faltaCapacidade }),
    [areaAtual, lotesDoPastoAtualizados, todosLotesNaAreaAtualizados, movimentacoes, categoriasManejo, hoje, capacidadeDoPasto, faltaCapacidade]
  );

  // Casca v12 (PainelPasto): o que as abas leem e o que cada permissão libera.
  const areaIdDoPasto = areaAtual?.id || lotesDoPasto[0]?.area_atual_id || null;
  const areaNomeDoPasto = areaAtual?.nome || '';
  const visualizacaoNormalizada = normalizarVisualizacaoRebanho(visualizacaoRebanho);
  const dadosDoPasto = useMemo(() => ({
    areaId: areaIdDoPasto,
    areaNome: areaNomeDoPasto,
    setorNome: setorNome || '',
    lotesDoPasto,
    descansos,
    empresaId: empresaSelecionadaId || null,
    suplementacao,
    onAbrirCocho,
    // Nome da outra área quando o registro antigo gravou o nome vazio (aba Histórico).
    areas,
    plano: planoDoPasto,
    visualizacaoRebanho: visualizacaoNormalizada,
  }), [areaIdDoPasto, areaNomeDoPasto, setorNome, lotesDoPasto, descansos, empresaSelecionadaId, suplementacao, onAbrirCocho, areas, planoDoPasto, visualizacaoNormalizada]);
  const permissoesDoPasto = useMemo(() => ({
    mover: permissions.mover_lotes !== false,
    pesar: permissions.pesar_lotes !== false,
    historico: permissions.visualizar_historico_movimentacoes_lote !== false,
    supl: permissions.visualizar_cochos_suplementacao !== false,
    detalhesCocho: permissions.visualizar_detalhes_cochos !== false,
    lancarSupl: permissions.lancar_suplementacao !== false,
    historicoCocho: permissions.visualizar_historico_cocho !== false,
  }), [permissions]);

  const movimentacaoMutation = useMutation({
    // D-PROD-429: sem internet a transferência fica guardada no aparelho. Com o modo padrão ('online') o React Query
    // PAUSARIA a mutação sem internet e o botão ficaria "Movimentando…" para sempre.
    networkMode: 'always',
    mutationFn: async (formData) => {
      console.log('🔄 INICIANDO MOVIMENTAÇÃO');
      if (!modoLedger) {
        throw Object.assign(new Error('sem-ledger'), { mensagemTela: MENSAGENS_MANEJO_REBANHO.REBANHO_LEDGER_INATIVO });
      }
      // O cache de áreas pode não ter a área criada há pouco (caso real: destino
      // gravado com id certo e nome vazio). Faltando alguma, relê as áreas.
      let areasConhecidas = areas;
      const idsDasAreas = /** @type {{ area_saida_id?: string, area_entrada_id?: string }} */ (/** @type {unknown} */ (formData));
      const faltaArea = [idsDasAreas.area_saida_id, idsDasAreas.area_entrada_id].some(
        (id) => id && !areaPorId(areasConhecidas, id)
      );
      if (faltaArea && navigator.onLine) {
        const frescas = await refreshMapaCacheEntry('areas', empresaSelecionadaId, { force: true });
        if (frescas?.length) {
          areasConhecidas = frescas;
          queryClient.setQueryData(['mapa-areas', empresaSelecionadaId], frescas);
        }
      }
      const areaEntrada = areaPorId(areasConhecidas, formData.area_entrada_id);

      // R2E-P1 (D-PROD-107): empresa no ledger → UM comando do servidor por
      // confirmação (posições + quantidades). Sem validação temporal no
      // navegador (o servidor confere a linha do tempo inteira), sem PATCH/POST
      // e sem lote derivado. Sem posição não há caminho de escrita no navegador
      // (recusado no topo desta função, antes de qualquer requisição).
      if (modoLedger) {
        const dadosLedger = /** @type {any} */ (formData);
        const { corpo, faltando } = corpoTransferenciaLedger({ empresaId: empresaSelecionadaId, areaDestinoId: dadosLedger.area_entrada_id, data: dadosLedger.data_movimentacao, posicoes: lotes, formData: dadosLedger });
        if (faltando.length || !corpo.itens.length) {
          throw Object.assign(new Error('ledger'), { mensagemTela: t("livestock.quantidadeMaiorQueAsPosicoesDestaArea", "Quantidade maior que as posições desta área ({{faltando}}). Nada foi gravado.", { faltando: faltando.map((f) => `${mostrarGravado(f.categoria, "categoria")}: faltam ${f.faltam}`).join(', ') || t("livestock.nadaAMover", "nada a mover") }) });
        }
        // Uma chave idempotente por abertura do diálogo: reenvio do MESMO conteúdo
        // (duplo toque, mesmo depois de o servidor responder) vira replay, nunca 2ª transferência.
        if (!chaveTransferenciaLedger.current) {
          chaveTransferenciaLedger.current = `ledger-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
        }
        // D-PROD-440 (fatia 4): a transferência vai SEM fechamento do cocho. O servidor fecha a passagem de quem saiu
        // (estimada) e abre a de quem entrou na mesma transação; o ciclo do cocho continua aberto.
        const origens = [...new Set(lotes.filter((l) => corpo.itens.some((i) => i.posicao_id === l.id)).map((l) => l.area_atual_id).filter(Boolean))];
        const nomeOrigem = lotes.find((l) => l.area_atual_id === origens[0])?.area_atual_nome || 'pasto';
        const totalMovido = corpo.itens.reduce((s, i) => s + Number(i.quantidade || 0), 0);
        const rotulo = t("livestock.transferenciaCab", "Transferência · {{totalMovido}} cab · {{nomeOrigem}} → {{nome}}", { totalMovido, nomeOrigem, nome: areaEntrada?.nome || t("livestock.pasto", "pasto") });
        let envio;
        try {
          envio = await registrarComandoDoRebanho('transferencia', corpo, {
            operationId: chaveTransferenciaLedger.current,
            empresaId: empresaSelecionadaId,
            tela: { rotulo, areas: [...origens, corpo.area_destino_id], area_destino_nome: areaEntrada?.nome ?? null },
          });
        } catch (erro) {
          throw Object.assign(new Error('ledger'), { mensagemTela: mensagemDaTransferenciaLedger(erro) });
        }
        if (envio.aguardandoEnvio) {
          transferenciaGuardada.current = true;
          motivoDaEsperaRef.current = envio.motivoDaEspera ?? null;
          return [];
        }
        const resposta = /** @type {any} */ (envio.resposta);
        return resposta?.movimentacao ? [resposta.movimentacao] : [];
      }
    },
    onSuccess: async () => {
      if (transferenciaGuardada.current) {
        transferenciaGuardada.current = false;
        toast[tomDoGuardadoNoAparelho(motivoDaEsperaRef.current)](mensagemDeGuardadoNoAparelho(t("finance.transferencia", "Transferência"), motivoDaEsperaRef.current));
      } else {
        toast.success(t("livestock.gadoMovidoComSucesso", "Gado movido com sucesso!"));
      }
      setAreaDestinoPreSelecionada(null);
      setShowMovimentacao(false);
      void aposEscritaNoRebanho(queryClient, empresaSelecionadaId);

      onClose();
    },
    onError: (error) => {
      console.error('❌ Erro:', error);
      const codigo = codigoDoErro(error);
      toast.error(/** @type {any} */ (error)?.mensagemTela || (codigo && MENSAGENS_MANEJO_REBANHO[codigo]) || t("livestock.erroAoMoverGado", "❌ Erro ao mover gado"));
    }
  });

  const handleMovimentacao = async (formData) => {
    // PR174-R1: no ledger a pesagem é o comando próprio (menu Pesar), sobre as posições.
    // Trava síncrona + espera da mutação: o formulário fica "Movimentando…" até o
    // servidor responder e um segundo toque não vira segundo envio (achado no E2E).
    if (modoLedger) {
      if (transferenciaEmAndamento.current) return;
      // D-PROD-429: sem internet a transferência fica guardada no aparelho (a mutação roda com `networkMode: 'always'`).
      transferenciaEmAndamento.current = true;
      try {
        await movimentacaoMutation.mutateAsync(formData);
      } catch {
        /* onError já mostrou a mensagem; o diálogo continua aberto */
      } finally {
        transferenciaEmAndamento.current = false;
      }
      return;
    }
    recusarManejoSemLedger();
  };

  /**
   * R2D-P1 (D-PROD-105): Morte e Abate — UMA confirmação do formulário (todas as
   * categorias) é UM comando do servidor: ele escolhe os lotes da área pela
   * política determinística, baixa todos numa transação e grava UM movimento
   * cancelável como unidade. Nada de laço de comandos por lote, nem POST+PATCH
   * legado: offline fica indisponível antes de qualquer requisição. Erro
   * definitivo ou desconhecido: o diálogo continua aberto com a explicação.
   */
  const [enviandoBaixa, setEnviandoBaixa] = useState(false);
  const baixaEmAndamento = useRef(false);
  const executarBaixa = async (tipo, formData, data, fechar) => {
    if (!modoLedger) return recusarManejoSemLedger();
    // Trava síncrona: duplo clique antes da nova renderização não gera 2º POST.
    if (baixaEmAndamento.current) return;
    baixaEmAndamento.current = true;
    setEnviandoBaixa(true);
    // `tipo` é o valor do comando; o que se lê é o rótulo.
    const rotulo = tipo === 'Morte' ? t("livestock.morte", "Morte") : t("maps.abate", "Abate");
    try {
      const corpo = corpoBaixa({ tipo, empresaId: empresaSelecionadaId, areaId: areaDoManejo(), data, observacoes: formData.observacoes, linhas: formData.linhas, loteIds: formData.lote_ids?.length ? formData.lote_ids : lotes.map((l) => l.id) });
      const total = (corpo.linhas || []).reduce((s, l) => s + Number(l.quantidade || 0), 0);
      const envio = await registrarComandoDoRebanho('baixa', corpo, {
        empresaId: empresaSelecionadaId,
        tela: { rotulo: `${rotulo} · ${total} cab · ${nomeDoPastoDoManejo()}`, area_nome: nomeDoPastoDoManejo() },
      });
      if (envio.aguardandoEnvio) {
        toast[tomDoGuardadoNoAparelho(envio.motivoDaEspera)](mensagemDeGuardadoNoAparelho(rotulo, envio.motivoDaEspera));
        fechar(false);
        onClose();
        void aposEscritaNoRebanho(queryClient, empresaSelecionadaId);
        return;
      }
      const resposta = /** @type {any} */ (envio.resposta);
      const distribuicao = (resposta?.movimentacao?.baixa?.lotes || []).map((l) => `${l.nome}: ${l.quantidade}`).join(', ');
      toast.success(
        resposta?.replay
          ? t("livestock.oServidorJaTinhaEsteRegistroNada2", "{{tipo}}: o servidor já tinha este registro (nada duplicado)", { tipo: rotulo })
          : t("livestock.registradoCab", "{{tipo}} registrado: {{quantidade_animais}} cab{{valor}}", { tipo: rotulo, quantidade_animais: resposta?.movimentacao?.quantidade_animais ?? '', valor: distribuicao ? ` (${distribuicao})` : '' })
      );
      fechar(false);
      onClose();
      void aposEscritaNoRebanho(queryClient, empresaSelecionadaId);
    } catch (erro) {
      toast.error(mensagemDaTransferenciaLedger(erro));
    } finally {
      baixaEmAndamento.current = false;
      setEnviandoBaixa(false);
    }
  };

  const handleMorte = (formData) => executarBaixa('Morte', formData, formData.data_ocorrencia, setShowMorte);

  /**
   * R2B-P1 (D-PROD-101): Nascimento, Pesagem e Mudança de Categoria vão por UM
   * comando atômico do servidor por confirmação — todas as linhas e lotes numa
   * transação, cancelável como unidade. Offline: indisponível (sem fallback de
   * POST+PATCH soltos). Erro: nada gravado, mensagem clara; o formulário fica
   * aberto para corrigir ou reenviar o MESMO registro (mesma chave).
   */
  const manejoEmAndamento = useRef(false);
  const executarManejoRebanho = async (corpo, rotulo, fechar) => {
    if (!modoLedger) return recusarManejoSemLedger();
    // Trava síncrona: um segundo toque antes da resposta não vira um segundo manejo.
    if (manejoEmAndamento.current) return;
    manejoEmAndamento.current = true;
    try {
      const cabecas = (corpo.linhas || []).reduce((s, l) => s + Number(l.quantidade || 0), 0);
      const envio = await registrarComandoDoRebanho('manejo', corpo, {
        empresaId: empresaSelecionadaId,
        tela: {
          rotulo: `${rotulo}${cabecas > 0 ? ` · ${cabecas} cab` : ''} · ${nomeDoPastoDoManejo()}`,
          area_nome: nomeDoPastoDoManejo(),
          categorias_manejo_nome: nomesDasCategoriasDeManejo(),
        },
      });
      const resposta = /** @type {any} */ (envio.resposta);
      if (envio.aguardandoEnvio) toast[tomDoGuardadoNoAparelho(envio.motivoDaEspera)](mensagemDeGuardadoNoAparelho(rotulo, envio.motivoDaEspera));
      else toast.success(resposta?.replay ? t("livestock.oServidorJaTinhaEsteRegistroNada", "{{rotulo}}: o servidor já tinha este registro (nada duplicado)", { rotulo }) : t("livestock.registrado", "{{rotulo}} registrado", { rotulo }));
      fechar(false);
      onClose();
      void aposEscritaNoRebanho(queryClient, empresaSelecionadaId);
    } catch (erro) {
      toast.error(mensagemDaTransferenciaLedger(erro));
    } finally {
      manejoEmAndamento.current = false;
    }
  };

  const areaDoManejo = () => lotes[0]?.area_atual_id;
  /** D-PROD-429: o nome do pasto no rótulo da janela Sincronização. */
  const nomeDoPastoDoManejo = () => lotes[0]?.area_atual_nome || 'pasto';
  /** D-PROD-429: nome da categoria de manejo nova (o grupo que nasce no aparelho já aparece com ele). */
  const nomesDasCategoriasDeManejo = () =>
    Object.fromEntries((Array.isArray(categoriasManejo) ? categoriasManejo : []).filter((c) => c?.id).map((c) => [c.id, c.nome ?? null]));

  /**
   * Etapa 4: manejo "Identificador" de um grupo do modelo novo (pasto +
   * categoria) — UM comando do servidor; online-only, pendência idempotente.
   * Grupo reorganizado no servidor (REBANHO_POSICAO_MIGRADA): relê as posições.
   */
  const gruposPastoCategoria = (lotes || []).filter(ehGrupoPastoCategoria);
  const enviarIdentificadorDoGrupo = async (corpo) => {
    if (!modoLedger) return recusarManejoSemLedger();
    try {
      const grupo = (lotes || []).find((l) => l.id === corpo.posicao_id);
      const envio = await registrarComandoDoRebanho('identificador', corpo, {
        empresaId: empresaSelecionadaId,
        tela: {
          rotulo: t("livestock.identificadorCab", "Identificador · {{quantidade}} cab · {{nome}}", { quantidade: corpo.quantidade, nome: grupo?.nome || nomeDoPastoDoManejo() }),
          areas: grupo?.area_atual_id ? [grupo.area_atual_id] : [],
        },
      });
      const resposta = /** @type {any} */ (envio.resposta);
      if (envio.aguardandoEnvio) toast[tomDoGuardadoNoAparelho(envio.motivoDaEspera)](mensagemDeGuardadoNoAparelho(t("livestock.identificador", "Identificador"), envio.motivoDaEspera));
      else toast.success(resposta?.replay ? t("livestock.identificadorOServidorJaTinhaEsteRegistro", "Identificador: o servidor já tinha este registro (nada duplicado)") : t("livestock.identificadorRegistrado", "Identificador registrado"));
      setShowIdentificador(false);
      onClose();
      void aposEscritaNoRebanho(queryClient, empresaSelecionadaId);
    } catch (erro) {
      toast.error(mensagemDaTransferenciaLedger(erro));
      if (codigoDoErro(erro) === 'REBANHO_POSICAO_MIGRADA') {
        setShowIdentificador(false);
        onClose();
        void aposEscritaNoRebanho(queryClient, empresaSelecionadaId);
      }
    }
  };

  const handleNascimento = (formData) =>
    executarManejoRebanho(corpoNascimento({ empresaId: empresaSelecionadaId, areaId: areaDoManejo(), formData }), t("livestock.nascimento", "Nascimento"), setShowNascimento);

  const handleAbate = (formData) => executarBaixa('Abate', formData, formData.data_abate, setShowAbate);

  const handleMudancaCategoria = (formData) =>
    executarManejoRebanho(
      corpoMudancaCategoria({
        empresaId: empresaSelecionadaId,
        areaId: areaDoManejo(),
        formData,
        loteIds: Array.isArray(formData?.lotes_selecionados) && formData.lotes_selecionados.length
          ? formData.lotes_selecionados
          : lotes.map((l) => l.id),
      }),
      t("livestock.mudancaDeCategoria2", "Mudança de categoria"),
      setShowMudancaCategoria
    );

  // D-PROD-508: ação simples "Renomear lote" / "Atribuir lote" (online-only, atômica, idempotente).
  const usaLoteOperacional = gruposPastoCategoria.length > 0;
  const todosSemLote = usaLoteOperacional && gruposPastoCategoria.every((g) => loteDaPosicao(g).semLote);
  const tituloAcaoLote = todosSemLote ? t("livestock.atribuirLote", "Atribuir lote") : t("livestock.renomearLote", "Renomear lote");

  const enviarLoteOperacional = async (corpo) => {
    if (!modoLedger) return recusarManejoSemLedger();
    try {
      const resposta = /** @type {any} */ (await registrarLoteOperacional(corpo));
      if (resposta?.replay) {
        toast.success(t("livestock.loteAtualizadoOServidorJaTinhaEste", "Lote atualizado: o servidor já tinha este registro (nada duplicado)."));
      } else if (resposta?.modo_execucao === 'renomeacao_integral') {
        toast.success(t("livestock.loteRenomeadoPara", "Lote renomeado para {{nome}}.", { nome: resposta?.lote_operacional?.nome || corpo.novo_nome }));
      } else if (resposta?.modo_execucao === 'atribuicao') {
        toast.success(t("livestock.animaisAtribuidosAoLote", "Animais atribuídos ao lote {{nome}}.", { nome: resposta?.lote_operacional?.nome || corpo.novo_nome }));
      } else {
        toast.success(t("livestock.animaisReatribuidosAoLote", "Animais reatribuídos ao lote {{nome}}.", { nome: resposta?.lote_operacional?.nome || corpo.novo_nome }));
      }
      setShowRenomear(false);
      onClose();
      void aposEscritaNoRebanho(queryClient, empresaSelecionadaId);
    } catch (erro) {
      const msg = erro?.details?.offline
        ? t("livestock.semInternetAAlteracaoDeLoteExige2", "Sem internet: a alteração de lote exige conexão com o servidor. Nada foi gravado.")
        : mensagemDaTransferenciaLedger(erro);
      toast.error(msg);
      if (codigoDoErro(erro) === 'REBANHO_SELECAO_DESATUALIZADA' || codigoDoErro(erro) === 'REBANHO_POSICAO_MIGRADA') {
        void aposEscritaNoRebanho(queryClient, empresaSelecionadaId);
      }
      throw Object.assign(new Error(msg), { mensagemTela: msg });
    }
  };

  const handlePesagem = async (formData) => {
    if (!modoLedger) return recusarManejoSemLedger();
    const lotesParaPesar = lotes;
    const corpo = corpoPesagem({ empresaId: empresaSelecionadaId, areaId: lotesParaPesar[0]?.area_atual_id, lotes: lotesParaPesar, formData });
    if (!corpo.linhas.length) {
      toast.error(t("livestock.nenhumLoteComPesoValidoParaRegistrar", "Nenhum lote com peso válido para registrar."));
      return;
    }
    await executarManejoRebanho(corpo, t("livestock.pesagem", "Pesagem"), setShowPesagem);
  };

  // D-PROD-430: a janela de mover (sozinha com `apenasMovimentacao`).
  const dialogoMover = (
    <>
      <LancLoteDialogo open={showMovimentacao} onOpenChange={(open) => {
          setShowMovimentacao(open);
          if (!open) setAreaDestinoPreSelecionada(null);
          if (!open && apenasMovimentacao) onClose?.();
        }} titulo={t("livestock.moverLotes", "Mover Lotes")} largo>
          <FormularioMovimentacaoLote
              lotesOriginais={lotes}
              areaOrigem={areaAtual}
              areaDestinoPreSelecionada={areaDestinoPreSelecionada}
              categoriasManejo={categoriasManejo}
              onSubmit={handleMovimentacao}
              onCancel={() => {
                setAreaDestinoPreSelecionada(null);
                setShowMovimentacao(false);
                if (apenasMovimentacao) onClose?.();
              }} />
      </LancLoteDialogo>
    </>
  );

  // D-PROD-430: só a movimentação (arrastar e dois toques): sem o painel do pasto ao fundo.
  if (apenasMovimentacao) return modoLedger ? dialogoMover : null;

  if (loadingInicial) {
    return (
      // Mesma raiz da casca v12 (diálogo já no tamanho final, sem pular quando os dados chegam).
      <div className="mk-dp" translate="no">
        <div className="mk-dp__corpo mk-dp__corpo--cards">
          <div className="rounded-[var(--ds-r-campo)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] p-4 flex items-center gap-3">
            <div className="animate-spin w-5 h-5 border-2 border-[var(--ds-acento)] border-t-transparent rounded-full" />
            <span className="text-xs font-medium text-[var(--ds-texto)]">{t("livestock.carregandoDetalhesDoLote", "Carregando detalhes do lote...")}</span>
          </div>
        </div>
      </div>
    );
  }

  // D-PROD-119: os quadros de Manejos e Históricos (separados); D-PROD-218: numa
  // tela empilhada da casca ("Manejos e históricos"), aberta pelo rodapé.
  const acoes = (() => {
        // Etapa 3B-1 (D-PROD-410): sem Junção de lotes — no modelo pasto × categoria o grupo igual já é um só.
        const abrirRenomear = () => {
          // D-PROD-139: no ledger, edita nome e identificação da POSIÇÃO (este
          // grupo nesta área) por comando próprio; o Cadastro de Lotes não é escrito.
          // D-PROD-429: um grupo que só existe no aparelho (nasceu de um manejo feito sem internet) ainda não tem
          // posição no servidor: editar a informação dele fica para depois do envio.
          if (lotes.length === 1 && lotes[0]?._grupoNovoNoAparelho) {
            toast.info(t("livestock.esteGrupoNasceuDeUmManejoFeito", "Este grupo nasceu de um manejo feito sem internet e ainda espera envio: editar a informação dele fica para depois do envio."));
            return;
          }
          if (lotes.length === 1) {
            setLoteParaRenomear(lotes[0]);
          } else {
            setLoteParaRenomear(null);
          }
          setShowRenomear(true);
        };
        const manejos = [
          permissions.registrar_abate !== false && { nome: t("livestock.saida", "Saída"), Icone: IconeSaida, onClick: () => abrirManejo(setShowAbate) },
          permissions.mover_lotes !== false && { nome: t("livestock.mover2", "Mover"), Icone: IconeMoverAnimais, onClick: () => abrirManejo(setShowMovimentacao) },
          permissions.mudar_categoria_lotes !== false && { nome: t("livestock.mudarCategoria", "Mudar Categoria"), Icone: IconeMudarCategoria, onClick: () => abrirManejo(setShowMudancaCategoria) },
          permissions.registrar_nascimento !== false && { nome: t("livestock.nascimento", "Nascimento"), Icone: IconeNascimento, onClick: () => abrirManejo(setShowNascimento) },
          permissions.registrar_morte !== false && { nome: t("livestock.morte", "Morte"), Icone: IconeMorte, onClick: () => abrirManejo(setShowMorte) },
          permissions.pesar_lotes !== false && { nome: t("livestock.pesar", "Pesar"), Icone: IconePesar, onClick: () => abrirManejo(setShowPesagem) },
          permissions.renomear_lotes !== false && (usaLoteOperacional
            ? { nome: tituloAcaoLote, Icone: IconeEditarInformacao, onClick: () => abrirManejo(setShowRenomear) }
            : { nome: t("livestock.editarInformacao", "Editar Informação"), Icone: IconeEditarInformacao, onClick: abrirRenomear }),
          // Etapa 4: nos grupos do modelo pasto × categoria.
          permissions.renomear_lotes !== false && gruposPastoCategoria.length > 0 && { nome: t("livestock.identificador", "Identificador"), Icone: IconeIdentificador, onClick: () => abrirManejo(setShowIdentificador), frase: t("livestock.marcarOuTirarAMarca", "Marcar ou tirar a marca") },
        ].filter(Boolean);
        const historicos = [
          permissions.visualizar_historico_movimentacoes_lote !== false && { nome: t("livestock.movimentacao", "Movimentação"), rotulo: t("livestock.historicoDeMovimentacao", "Histórico de Movimentação"), Icone: IconeHistoricoMovimentacao, onClick: () => setShowHistorico(true) },
          permissions.visualizar_historico_suplementacao_lote !== false && { nome: t("livestock.suplementacao", "Suplementação"), rotulo: t("livestock.historicoDeSuplementacao", "Histórico de Suplementação"), Icone: IconeHistoricoSuplementacao, onClick: () => setShowHistoricoSupl(true) },
        ].filter(Boolean);
        return <AcoesDoLote grupos={[{ titulo: t("livestock.manejos", "Manejos"), itens: manejos }, { titulo: t("livestock.historicos", "Históricos"), itens: historicos }]} />;
      })();

  // A raiz do conteúdo é o `.mk-dp` da casca (filho direto do `.mk-ll` do
  // diálogo: o CSS v12 depende disso). Os diálogos abaixo são portais.
  return (
    <>
      <PainelPasto
        modelo={modelo}
        setorNome={setorNome}
        permissoes={permissoesDoPasto}
        dados={dadosDoPasto}
        manejos={acoes}
        onMover={() => abrirManejo(setShowMovimentacao)}
        onPesar={() => abrirManejo(setShowPesagem)}
        onAlvo={aoMudarAlvo}
        escopoPreferencias={escopoPreferencias} />

      {dialogoMover}

      <LancLoteDialogo open={showMorte} onOpenChange={setShowMorte} titulo={t("livestock.registrarMorte", "Registrar Morte")}>
          {showMorte &&
            <FormularioMorte
              lote={lotes}
              onSubmit={handleMorte}
              enviando={enviandoBaixa}
              onCancel={() => setShowMorte(false)} />

            }
      </LancLoteDialogo>

      <LancLoteDialogo open={showNascimento} onOpenChange={setShowNascimento} titulo={t("livestock.registrarNascimento", "Registrar Nascimento")}>
          {showNascimento &&
            <FormularioNascimento
              lote={lotes}
              onSubmit={handleNascimento}
              onCancel={() => setShowNascimento(false)} />

            }
      </LancLoteDialogo>

      <LancLoteDialogo open={showAbate} onOpenChange={setShowAbate} titulo={t("livestock.registrarSaida", "Registrar Saída")}>
          {showAbate &&
            <FormularioAbate
              lote={lotes}
              onSubmit={handleAbate}
              enviando={enviandoBaixa}
              onCancel={() => setShowAbate(false)} />

            }
      </LancLoteDialogo>

      <LancLoteDialogo open={showMudancaCategoria} onOpenChange={setShowMudancaCategoria} titulo={t("livestock.mudancaDeCategoria", "Mudança de Categoria")}>
          <FormularioMudancaCategoria
              lote={lotes}
              onSubmit={handleMudancaCategoria}
              onCancel={() => setShowMudancaCategoria(false)} />
      </LancLoteDialogo>

      <LancLoteDialogo open={showPesagem} onOpenChange={setShowPesagem} titulo={t("livestock.registrarPesagem", "Registrar Pesagem")}>
          {showPesagem &&
            <FormularioPesagem
              lote={lotes}
              onSubmit={handlePesagem}
              onCancel={() => setShowPesagem(false)} />

            }
      </LancLoteDialogo>

      <LancLoteDialogo open={showHistorico} onOpenChange={setShowHistorico} titulo={t("livestock.historicoDeMovimentacao", "Histórico de Movimentação")} largo somenteLeitura>
          <HistoricoMovimentacoes lotes={lotes} areaId={areaAtual?.id} />
      </LancLoteDialogo>

      <LancLoteDialogo open={showHistoricoSupl} onOpenChange={setShowHistoricoSupl} titulo={t("livestock.historicoDeSuplementacao", "Histórico de Suplementação")} largo somenteLeitura>
          {lotes.map((lote, i) =>
            <div key={lote.id} className={i > 0 ? "mk-hist__separador" : undefined}>
              <HistoricoSuplementacaoLote loteId={lote.id} loteNome={lote.nome} />
            </div>
          )}
      </LancLoteDialogo>

      <LancLoteDialogo open={showIdentificador} onOpenChange={setShowIdentificador} titulo={t("livestock.identificador", "Identificador")}>
          {showIdentificador &&
            <IdentificadorGrupoForm
              grupos={gruposPastoCategoria}
              empresaSelecionadaId={empresaSelecionadaId}
              onSubmit={enviarIdentificadorDoGrupo}
              onCancel={() => setShowIdentificador(false)} />
            }
      </LancLoteDialogo>

      {/* D-PROD-508: Renomear / Atribuir lote operacional (ou fallback legado em posições antigas) */}
      <LancLoteDialogo open={showRenomear} onOpenChange={setShowRenomear} titulo={usaLoteOperacional ? tituloAcaoLote : t("livestock.editarInformacao", "Editar Informação")}>
          {usaLoteOperacional ? (
            showRenomear ? (
              <RenomearLoteForm
                posicoes={gruposPastoCategoria}
                posicoesFazenda={Array.isArray(posicoesFazenda) ? posicoesFazenda : todosLotesNaArea}
                lotesExistentes={lotesOperacionaisExistentes}
                empresaSelecionadaId={empresaSelecionadaId}
                areaId={areaIdDoPasto}
                areaNome={areaNomeDoPasto}
                onSubmit={enviarLoteOperacional}
                onCancel={() => setShowRenomear(false)}
              />
            ) : null
          ) : !loteParaRenomear && lotes.length > 1 ?
            <div className="mk-ll">
              <p className="mk-ll__texto">{t("livestock.selecioneOGrupoDestaAreaParaEditar", "Selecione o grupo desta área para editar:")}</p>
              {lotes.filter((l) => !l._grupoNovoNoAparelho).map((l) =>
              <button type="button" key={l.id} className="mk-ll__opcao" onClick={() => {
                setLoteParaRenomear(l);
              }}>
                  <span>{nomeDoGrupo(l)}</span>
                  <span>{l.quantidade_cabecas} cab</span>
                </button>
              )}
            </div> :
            loteParaRenomear && modoLedger ?
            <EditarInformacaoPosicaoForm
              posicao={loteParaRenomear}
              empresaSelecionadaId={empresaSelecionadaId}
              onSalvo={(atualizada) => {
                // A posição aparece já com os valores gravados nas duas consultas que
                // o mapa usa (Detalhes e MapaGeral); aposEscritaNoRebanho relê do
                // servidor com force (gravando o IndexedDB) e só DEPOIS invalida as
                // consultas, então nenhuma releitura traz a cópia antiga (D-PROD-250).
                const aplicar = (dados) =>
                  Array.isArray(dados) ? dados.map((x) => (x?.id === atualizada?.id ? { ...x, ...atualizada } : x)) : dados;
                queryClient.setQueriesData({ queryKey: ['mapa-lotes', empresaSelecionadaId] }, aplicar);
                queryClient.setQueriesData({ queryKey: ['mapa-cache', 'lotes', empresaSelecionadaId] }, aplicar);
                void aposEscritaNoRebanho(queryClient, empresaSelecionadaId);
                setShowRenomear(false);
                onClose();
              }}
              onCancel={() => setShowRenomear(false)} /> :
            null}
      </LancLoteDialogo>
    </>);

}