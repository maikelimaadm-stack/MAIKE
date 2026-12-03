import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  listarProdutosDaEmpresa,
  criarEventoSuplementacao,
  registrarSuplementacaoEmLote,
} from "@/services/loteManejoService";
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
import { LancLoteDialogo } from "../lotes/LancamentoLoteUi";
import PainelPasto from "./detalhes-lote/PainelPasto";
import { montarModeloDetalhes } from "@/components/mapa/detalhes-lote/catalogo";
import { escopoValido } from "@/components/mapa/detalhes-lote/preferencias";
// Mantido aqui: é o ponto de carga do CSS da casca `.mk-dl8` (Resumo do Rebanho);
// tirá-lo mudaria a ordem da cascata daquele painel.
import "@/styles/mk-detalhes-lote.css";
import { IconeEditarInformacao, IconeHistoricoMovimentacao, IconeHistoricoSuplementacao, IconeMorte, IconeMoverAnimais, IconeMudarCategoria, IconeNascimento, IconePesar, IconeSaida } from "@/components/mapa/IconesManejo";
import { corpoNascimento, corpoPesagem, corpoMudancaCategoria, corpoBaixa, corpoTransferenciaLedger, ehPosicaoDoLedger, ehGrupoPastoCategoria } from "@/domain/lotes/manejoRebanho";
import { registrarComandoDoRebanho, mensagemDeGuardadoNoAparelho, mensagemDaTransferenciaLedger, codigoDoErro, MENSAGENS_MANEJO_REBANHO } from "@/services/manejoRebanhoService";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";

/**
 * Contrato do dono (D-PROD-107): `Lote` é só o cadastro de ENTRADA. O navegador
 * nunca grava efeito de manejo em Lote — nada de PATCH de saldo/área/status,
 * lote derivado ou fallback com várias requisições. Todo manejo do mapa vai pelos
 * comandos do servidor, que só rodam no ledger (o mapa entrega POSIÇÕES). Etapa 3C
 * (D-PROD-413): toda fazenda está no ledger; sem posição na tela (nada a manejar),
 * o manejo é recusado aqui, sem requisição.
 */
/** D-PROD-429: a ação que só existe com o grupo já no servidor. */
const AVISO_GRUPO_SO_NO_APARELHO = 'Este grupo nasceu de um manejo feito sem internet e ainda espera envio: editar a informação dele fica para depois do envio.';

const recusarManejoSemLedger = () => {
  toast.error(MENSAGENS_MANEJO_REBANHO.REBANHO_LEDGER_INATIVO);
};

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
 * }} props
 */
export default function DetalhesLote({ lotes: lotesDoPasto, onClose, permissions = {}, setorNome = "", suplementacao = null, onAbrirCocho = null, apenasMovimentacao = null }) {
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
  /** PR174-R1: aviso quando a transferência gravou e um passo seguinte (fechamento do consumo, sobras) falhou. */
  const avisoSobrasLedger = useRef(/** @type {string|null} */ (null));
  /** D-PROD-429: a transferência ficou guardada no aparelho (sem internet). */
  const transferenciaGuardada = useRef(false);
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

  const areaAtual = areas.find((a) => a.id === lotesDoPasto[0]?.area_atual_id) || { nome: lotesDoPasto[0]?.area_atual_nome || 'Desconhecida' };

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

  // Aguarda a leitura do cache local (IndexedDB) que é super rápida, para não exibir os dados zerados
  const loadingInicial = (loadingAreas && areas.length === 0) || (loadingLotesArea && todosLotesNaArea.length === 0);

  // Preferências do Detalhes do Lote POR USUÁRIO (fazenda + conta + empresa),
  // como os filtros do Mapa Geral. Sem as três partes, vale o padrão (sem filtro).
  const escopoPreferencias = useMemo(() => {
    const escopo = { clienteId: user?.cliente_id || null, login: user?.login || user?.email || null, empresaId: empresaSelecionadaId || null };
    return escopoValido(escopo) ? escopo : null;
  }, [user?.cliente_id, user?.login, user?.email, empresaSelecionadaId]);

  const modelo = useMemo(
    () => montarModeloDetalhes({ area: areaAtual, lotes: lotesDoPasto, lotesDaArea: todosLotesNaArea, movimentacoes, categoriasManejo, hoje: new Date() }),
    [areaAtual, lotesDoPasto, todosLotesNaArea, movimentacoes, categoriasManejo]
  );

  // Casca v12 (PainelPasto): o que as abas leem e o que cada permissão libera.
  const areaIdDoPasto = areaAtual?.id || lotesDoPasto[0]?.area_atual_id || null;
  const areaNomeDoPasto = areaAtual?.nome || '';
  const dadosDoPasto = useMemo(() => ({
    areaId: areaIdDoPasto,
    areaNome: areaNomeDoPasto,
    setorNome: setorNome || '',
    lotesDoPasto,
    movimentacoes,
    empresaId: empresaSelecionadaId || null,
    suplementacao,
    onAbrirCocho,
    // Nome da outra área quando o registro antigo gravou o nome vazio (aba Histórico).
    areas,
  }), [areaIdDoPasto, areaNomeDoPasto, setorNome, lotesDoPasto, movimentacoes, empresaSelecionadaId, suplementacao, onAbrirCocho, areas]);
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

      /**
       * Sobras do cocho do destino: abre o novo lançamento de suplementação com
       * a sobra anterior e o vincula às cabeças que ficaram na área de destino.
       * No ledger (PR174-R1) isto é um PASSO SEPARADO, depois do comando da
       * transferência: as linhas citam posições e o servidor grava posicao_id +
       * lote_id da entrada (resolverPosicoesNosDocumentos).
       */
      const registrarSobrasNoDestino = async (lotesAtualizadosDestino) => {
        const totalMovimentado = formData.mover_todos === 'sim'
          ? lotes.reduce((sum, lote) => sum + Number(lote.quantidade_cabecas || 0), 0)
          : (formData.movimentacoes || []).reduce((sum, mov) => sum + Number(mov.quantidade || 0), 0);

        const produtosEmpresa = await listarProdutosDaEmpresa(empresaSelecionadaId);
        const lotesParaHistoricoSuplementacao = lotesAtualizadosDestino.filter((lote) =>
          lote.area_atual_id === formData.area_entrada_id &&
          lote.status === 'Ativo' &&
          Number(lote.quantidade_cabecas || 0) > 0
        );
        const totalCabecasHistorico = lotesParaHistoricoSuplementacao.reduce((sum, lote) => sum + Number(lote.quantidade_cabecas || 0), 0);
        const pesoMedioHistorico = totalCabecasHistorico > 0
          ? lotesParaHistoricoSuplementacao.reduce((sum, lote) => sum + Number(lote.peso_medio_kg || 0) * Number(lote.quantidade_cabecas || 0), 0) / totalCabecasHistorico
          : 0;

        for (const sobra of formData.sobras_destino_aproveitar) {
          const produtoSobra = produtosEmpresa.find((produto) => produto.id === sobra.produto_id || produto.nome_produto === sobra.produto) || null;
          const percentualPV = Number(produtoSobra?.percentual_consumo_pv || 0);
          const consumoEsperadoGrupo = percentualPV > 0 && pesoMedioHistorico > 0
            ? (pesoMedioHistorico * (percentualPV / 100)) * totalCabecasHistorico
            : null;
          const novoEventoSuplementacao = await criarEventoSuplementacao({
            empresa_id: empresaSelecionadaId,
            ponto_suplementacao_id: sobra.ponto_id,
            ponto_nome: sobra.ponto_nome,
            area_id: formData.area_entrada_id,
            area_nome: areaEntrada?.nome || '',
            area_ids: [formData.area_entrada_id],
            area_nomes: [areaEntrada?.nome || ''].filter(Boolean),
            data_lancamento: formData.data_movimentacao,
            produto: sobra.produto,
            produto_id: sobra.produto_id || null,
            tipo_consumo: sobra.tipo_consumo || null,
            quantidade_total_kg: 0,
            sobra_kg: Number(sobra.sobra_kg || 0),
            dias_periodo: null,
            consumo_diario_grupo_kg: null,
            total_cabecas_afetadas: totalCabecasHistorico || totalMovimentado,
            peso_medio_lotes_kg: pesoMedioHistorico || null,
            consumo_esperado_pv_kg: consumoEsperadoGrupo,
            percentual_consumo_pv_usado: percentualPV > 0 ? percentualPV : null,
            observacoes: `Novo lançamento de consumo aberto automaticamente após movimentação, aproveitando sobra anterior de ${Number(sobra.sobra_kg || 0).toFixed(2)} kg.`,
          });

          if (lotesParaHistoricoSuplementacao.length > 0) {
            await registrarSuplementacaoEmLote(lotesParaHistoricoSuplementacao.map((lote) => ({
              empresa_id: empresaSelecionadaId,
              suplementacao_evento_id: novoEventoSuplementacao.id,
              lote_id: lote.id,
              lote_nome: lote.nome,
              categoria: lote.categoria,
              fator_consumo: 1,
              peso_medio_lote_kg: Number(lote.peso_medio_kg || 0) || null,
              consumo_esperado_pv_lote_kg: percentualPV > 0 && Number(lote.peso_medio_kg || 0) > 0
                ? Number(lote.peso_medio_kg || 0) * (percentualPV / 100) * Number(lote.quantidade_cabecas || 0)
                : null,
              data_lancamento: formData.data_movimentacao,
              produto: sobra.produto,
              cabecas_na_area: Number(lote.quantidade_cabecas || 0),
              peso_consumo_lote: Number(lote.quantidade_cabecas || 0),
              percentual_consumo_lote: totalMovimentado > 0 ? Number(lote.quantidade_cabecas || 0) / totalMovimentado : 0,
              dias_periodo: null,
              consumo_unitario_dia: null,
              consumo_por_cabeca_dia_kg: null,
              consumo_total_lote_periodo_kg: null,
            })));
          }
        }
      
      };

      // R2E-P1 (D-PROD-107): empresa no ledger → UM comando do servidor por
      // confirmação (posições + quantidades). Sem validação temporal no
      // navegador (o servidor confere a linha do tempo inteira), sem PATCH/POST
      // e sem lote derivado. Sem posição não há caminho de escrita no navegador
      // (recusado no topo desta função, antes de qualquer requisição).
      if (modoLedger) {
        const dadosLedger = /** @type {any} */ (formData);
        avisoSobrasLedger.current = null;
        const { corpo, faltando } = corpoTransferenciaLedger({ empresaId: empresaSelecionadaId, areaDestinoId: dadosLedger.area_entrada_id, data: dadosLedger.data_movimentacao, posicoes: lotes, formData: dadosLedger });
        if (faltando.length || !corpo.itens.length) {
          throw Object.assign(new Error('ledger'), { mensagemTela: `Quantidade maior que as posições desta área (${faltando.map((f) => `${f.categoria}: faltam ${f.faltam}`).join(', ') || 'nada a mover'}). Nada foi gravado.` });
        }
        // Uma chave idempotente por abertura do diálogo: reenvio do MESMO conteúdo
        // (duplo toque, mesmo depois de o servidor responder) vira replay, nunca 2ª transferência.
        if (!chaveTransferenciaLedger.current) {
          chaveTransferenciaLedger.current = `ledger-${typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
        }
        // D-PROD-137 (SUP-01): o fechamento do consumo da ORIGEM, calculado no
        // passo do consumo, só é gravado com a transferência confirmada (recusa,
        // cancelamento e offline não deixam período fechado sem o gado ter saído).
        // D-PROD-429: vai junto da transferência e o envio dela o aplica depois da
        // confirmação — também quando ela fica guardada sem internet e sobe depois.
        // Só grava se o período continua aberto (não sobrescreve quem fechou no meio tempo).
        const fechamentos = Array.isArray(dadosLedger.fechamentos_consumo) ? dadosLedger.fechamentos_consumo : [];
        const origens = [...new Set(lotes.filter((l) => corpo.itens.some((i) => i.posicao_id === l.id)).map((l) => l.area_atual_id).filter(Boolean))];
        const nomeOrigem = lotes.find((l) => l.area_atual_id === origens[0])?.area_atual_nome || 'pasto';
        const totalMovido = corpo.itens.reduce((s, i) => s + Number(i.quantidade || 0), 0);
        const rotulo = `Transferência · ${totalMovido} cab · ${nomeOrigem} → ${areaEntrada?.nome || 'pasto'}`;
        let envio;
        try {
          envio = await registrarComandoDoRebanho('transferencia', corpo, {
            operationId: chaveTransferenciaLedger.current,
            empresaId: empresaSelecionadaId,
            tela: { rotulo, areas: [...origens, corpo.area_destino_id], area_destino_nome: areaEntrada?.nome ?? null },
            fechamentos,
          });
        } catch (erro) {
          throw Object.assign(new Error('ledger'), { mensagemTela: mensagemDaTransferenciaLedger(erro) });
        }
        if (envio.aguardandoEnvio) {
          // As sobras do destino abrem um lançamento novo no cocho: só com internet (o formulário já não as oferece
          // sem internet). Se a rede caiu bem no envio, com sobras escolhidas, a pessoa fica sabendo.
          transferenciaGuardada.current = true;
          if (Array.isArray(dadosLedger.sobras_destino_aproveitar) && dadosLedger.sobras_destino_aproveitar.length > 0) {
            avisoSobrasLedger.current = 'As sobras do cocho do destino NÃO foram registradas: registre a suplementação no cocho do destino quando houver internet.';
          }
          return [];
        }
        const resposta = /** @type {any} */ (envio.resposta);
        const avisosFechamento = [];
        const naoFechados = resposta?.fechamento_consumo?.naoFechados ?? [];
        const jaFechados = resposta?.fechamento_consumo?.jaFechados ?? [];
        if (naoFechados.length) {
          avisosFechamento.push(`Transferência registrada, mas o consumo de ${naoFechados.join(', ')} NÃO foi fechado. Feche-o no cocho (Lançar).`);
        }
        if (jaFechados.length) {
          avisosFechamento.push(`O consumo de ${jaFechados.join(', ')} já tinha sido fechado por outro lançamento e não foi alterado.`);
        }
        // A transferência JÁ está gravada. As sobras são um segundo passo
        // explícito: se falharem, o usuário vê exatamente isso (sem falso
        // sucesso e sem dizer "nada foi gravado" sobre a transferência).
        if (Array.isArray(dadosLedger.sobras_destino_aproveitar) && dadosLedger.sobras_destino_aproveitar.length > 0 && !resposta?.replay) {
          try {
            const posicoesAtuais = /** @type {any[]} */ ((await refreshMapaCacheEntry('lotes', empresaSelecionadaId, { force: true })) || []);
            await registrarSobrasNoDestino(posicoesAtuais);
          } catch (erroSobras) {
            avisoSobrasLedger.current = `Transferência registrada, mas as sobras do cocho NÃO foram registradas (${/** @type {any} */ (erroSobras)?.message || 'erro'}). Registre a suplementação no cocho do destino.`;
          }
        }
        if (avisosFechamento.length) {
          avisoSobrasLedger.current = [...avisosFechamento, avisoSobrasLedger.current].filter(Boolean).join(' ');
        }
        return resposta?.movimentacao ? [resposta.movimentacao] : [];
      }
    },
    onSuccess: async () => {
      if (transferenciaGuardada.current) {
        transferenciaGuardada.current = false;
        if (avisoSobrasLedger.current) {
          toast.warning(`${mensagemDeGuardadoNoAparelho('Transferência')} ${avisoSobrasLedger.current}`);
          avisoSobrasLedger.current = null;
        } else {
          toast.info(mensagemDeGuardadoNoAparelho('Transferência'));
        }
      } else if (avisoSobrasLedger.current) {
        toast.warning(avisoSobrasLedger.current);
        avisoSobrasLedger.current = null;
      } else {
        toast.success('Gado movido com sucesso!');
      }
      setAreaDestinoPreSelecionada(null);
      setShowMovimentacao(false);
      void aposEscritaNoRebanho(queryClient, empresaSelecionadaId);

      onClose();
    },
    onError: (error) => {
      console.error('❌ Erro:', error);
      const codigo = codigoDoErro(error);
      toast.error(/** @type {any} */ (error)?.mensagemTela || (codigo && MENSAGENS_MANEJO_REBANHO[codigo]) || '❌ Erro ao mover gado');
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
    try {
      const corpo = corpoBaixa({ tipo, empresaId: empresaSelecionadaId, areaId: areaDoManejo(), data, observacoes: formData.observacoes, linhas: formData.linhas, loteIds: lotes.map((l) => l.id) });
      const total = (corpo.linhas || []).reduce((s, l) => s + Number(l.quantidade || 0), 0);
      const envio = await registrarComandoDoRebanho('baixa', corpo, {
        empresaId: empresaSelecionadaId,
        tela: { rotulo: `${tipo} · ${total} cab · ${nomeDoPastoDoManejo()}`, area_nome: nomeDoPastoDoManejo() },
      });
      if (envio.aguardandoEnvio) {
        toast.info(mensagemDeGuardadoNoAparelho(tipo));
        fechar(false);
        onClose();
        void aposEscritaNoRebanho(queryClient, empresaSelecionadaId);
        return;
      }
      const resposta = /** @type {any} */ (envio.resposta);
      const distribuicao = (resposta?.movimentacao?.baixa?.lotes || []).map((l) => `${l.nome}: ${l.quantidade}`).join(', ');
      toast.success(
        resposta?.replay
          ? `${tipo}: o servidor já tinha este registro (nada duplicado)`
          : `${tipo} registrado: ${resposta?.movimentacao?.quantidade_animais ?? ''} cab${distribuicao ? ` (${distribuicao})` : ''}`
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
      if (envio.aguardandoEnvio) toast.info(mensagemDeGuardadoNoAparelho(rotulo));
      else toast.success(resposta?.replay ? `${rotulo}: o servidor já tinha este registro (nada duplicado)` : `${rotulo} registrado`);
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
          rotulo: `Identificador · ${corpo.quantidade} cab · ${grupo?.nome || nomeDoPastoDoManejo()}`,
          areas: grupo?.area_atual_id ? [grupo.area_atual_id] : [],
        },
      });
      const resposta = /** @type {any} */ (envio.resposta);
      if (envio.aguardandoEnvio) toast.info(mensagemDeGuardadoNoAparelho('Identificador'));
      else toast.success(resposta?.replay ? 'Identificador: o servidor já tinha este registro (nada duplicado)' : 'Identificador registrado');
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
    executarManejoRebanho(corpoNascimento({ empresaId: empresaSelecionadaId, areaId: areaDoManejo(), formData }), 'Nascimento', setShowNascimento);

  const handleAbate = (formData) => executarBaixa('Abate', formData, formData.data_abate, setShowAbate);

  const handleMudancaCategoria = (formData) =>
    executarManejoRebanho(corpoMudancaCategoria({ empresaId: empresaSelecionadaId, areaId: areaDoManejo(), formData }), 'Mudança de categoria', setShowMudancaCategoria);

  const handlePesagem = async (formData) => {
    if (!modoLedger) return recusarManejoSemLedger();
    const lotesParaPesar = lotes;
    const corpo = corpoPesagem({ empresaId: empresaSelecionadaId, areaId: lotesParaPesar[0]?.area_atual_id, lotes: lotesParaPesar, formData });
    if (!corpo.linhas.length) {
      toast.error('Nenhum lote com peso válido para registrar.');
      return;
    }
    await executarManejoRebanho(corpo, 'Pesagem', setShowPesagem);
  };

  // D-PROD-430: a janela de mover (sozinha com `apenasMovimentacao`).
  const dialogoMover = (
    <>
      <LancLoteDialogo open={showMovimentacao} onOpenChange={(open) => {
          setShowMovimentacao(open);
          if (!open) setAreaDestinoPreSelecionada(null);
          if (!open && apenasMovimentacao) onClose?.();
        }} titulo="Mover Lotes" lotes={lotes} largo>
          <FormularioMovimentacaoLote
              lotesOriginais={lotes}
              areaOrigem={areaAtual}
              areaDestinoPreSelecionada={areaDestinoPreSelecionada}
              podeLancarSuplementacao={/** @type {Record<string, unknown>} */ (permissions).lancar_suplementacao === true}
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
          <div className="rounded-lg border border-slate-200 bg-white p-4 flex items-center gap-3">
            <div className="animate-spin w-5 h-5 border-2 border-emerald-600 border-t-transparent rounded-full" />
            <span className="text-xs font-medium text-slate-700">Carregando detalhes do lote...</span>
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
            toast.info(AVISO_GRUPO_SO_NO_APARELHO);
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
          permissions.registrar_abate !== false && { nome: 'Saída', Icone: IconeSaida, onClick: () => abrirManejo(setShowAbate) },
          permissions.mover_lotes !== false && { nome: 'Mover', Icone: IconeMoverAnimais, onClick: () => abrirManejo(setShowMovimentacao) },
          permissions.mudar_categoria_lotes !== false && { nome: 'Mudar Categoria', Icone: IconeMudarCategoria, onClick: () => abrirManejo(setShowMudancaCategoria) },
          permissions.registrar_nascimento !== false && { nome: 'Nascimento', Icone: IconeNascimento, onClick: () => abrirManejo(setShowNascimento) },
          permissions.registrar_morte !== false && { nome: 'Morte', Icone: IconeMorte, onClick: () => abrirManejo(setShowMorte) },
          permissions.pesar_lotes !== false && { nome: 'Pesar', Icone: IconePesar, onClick: () => abrirManejo(setShowPesagem) },
          permissions.renomear_lotes !== false && { nome: 'Editar Informação', Icone: IconeEditarInformacao, onClick: abrirRenomear },
          // Etapa 4: nos grupos do modelo pasto × categoria.
          permissions.renomear_lotes !== false && gruposPastoCategoria.length > 0 && { nome: 'Identificador', Icone: IconeEditarInformacao, onClick: () => abrirManejo(setShowIdentificador), frase: 'Marcar ou tirar a marca' },
        ].filter(Boolean);
        const historicos = [
          permissions.visualizar_historico_movimentacoes_lote !== false && { nome: 'Movimentação', rotulo: 'Histórico de Movimentação', Icone: IconeHistoricoMovimentacao, onClick: () => setShowHistorico(true) },
          permissions.visualizar_historico_suplementacao_lote !== false && { nome: 'Suplementação', rotulo: 'Histórico de Suplementação', Icone: IconeHistoricoSuplementacao, onClick: () => setShowHistoricoSupl(true) },
        ].filter(Boolean);
        return <AcoesDoLote grupos={[{ titulo: 'Manejos', itens: manejos }, { titulo: 'Históricos', itens: historicos }]} />;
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

      <LancLoteDialogo open={showMorte} onOpenChange={setShowMorte} titulo="Registrar Morte" lotes={lotes}>
          {showMorte &&
            <FormularioMorte
              lote={lotes}
              categoriasManejo={categoriasManejo}
              onSubmit={handleMorte}
              enviando={enviandoBaixa}
              onCancel={() => setShowMorte(false)} />

            }
      </LancLoteDialogo>

      <LancLoteDialogo open={showNascimento} onOpenChange={setShowNascimento} titulo="Registrar Nascimento" lotes={lotes}>
          {showNascimento &&
            <FormularioNascimento
              lote={lotes}
              categoriasManejo={categoriasManejo}
              onSubmit={handleNascimento}
              onCancel={() => setShowNascimento(false)} />

            }
      </LancLoteDialogo>

      <LancLoteDialogo open={showAbate} onOpenChange={setShowAbate} titulo="Registrar Saída" lotes={lotes}>
          {showAbate &&
            <FormularioAbate
              lote={lotes}
              categoriasManejo={categoriasManejo}
              onSubmit={handleAbate}
              enviando={enviandoBaixa}
              onCancel={() => setShowAbate(false)} />

            }
      </LancLoteDialogo>

      <LancLoteDialogo open={showMudancaCategoria} onOpenChange={setShowMudancaCategoria} titulo="Mudança de Categoria" lotes={lotes}>
          <FormularioMudancaCategoria
              lote={lotes}
              categoriasManejo={categoriasManejo}
              onSubmit={handleMudancaCategoria}
              onCancel={() => setShowMudancaCategoria(false)} />
      </LancLoteDialogo>

      <LancLoteDialogo open={showPesagem} onOpenChange={setShowPesagem} titulo="Registrar Pesagem" lotes={lotes}>
          {showPesagem &&
            <FormularioPesagem
              lote={lotes}
              categoriasManejo={categoriasManejo}
              onSubmit={handlePesagem}
              onCancel={() => setShowPesagem(false)} />

            }
      </LancLoteDialogo>

      <LancLoteDialogo open={showHistorico} onOpenChange={setShowHistorico} titulo="Histórico de Movimentação" lotes={lotes} largo somenteLeitura>
          <HistoricoMovimentacoes lotes={lotes} areaId={areaAtual?.id} />
      </LancLoteDialogo>

      <LancLoteDialogo open={showHistoricoSupl} onOpenChange={setShowHistoricoSupl} titulo="Histórico de Suplementação" lotes={lotes} largo somenteLeitura>
          {lotes.map((lote, i) =>
            <div key={lote.id} className={i > 0 ? "mk-hist__separador" : undefined}>
              <HistoricoSuplementacaoLote loteId={lote.id} loteNome={lote.nome} />
            </div>
          )}
      </LancLoteDialogo>

      <LancLoteDialogo open={showIdentificador} onOpenChange={setShowIdentificador} titulo="Identificador" lotes={gruposPastoCategoria.length ? gruposPastoCategoria : lotes}>
          {showIdentificador &&
            <IdentificadorGrupoForm
              grupos={gruposPastoCategoria}
              empresaSelecionadaId={empresaSelecionadaId}
              onSubmit={enviarIdentificadorDoGrupo}
              onCancel={() => setShowIdentificador(false)} />
            }
      </LancLoteDialogo>

      {/* Dialog Editar Informação (a posição: o grupo desta área) */}
      <LancLoteDialogo open={showRenomear} onOpenChange={setShowRenomear} titulo="Editar Informação" lotes={loteParaRenomear ? [loteParaRenomear] : lotes}>
          {!loteParaRenomear && lotes.length > 1 ?
            <div className="mk-ll">
              <p className="mk-ll__texto">Selecione o grupo desta área para editar:</p>
              {lotes.filter((l) => !l._grupoNovoNoAparelho).map((l) =>
              <button type="button" key={l.id} className="mk-ll__opcao" onClick={() => {
                setLoteParaRenomear(l);
              }}>
                  <span>{l.nome}</span>
                  <span>{l.quantidade_cabecas} cab · {l.categoria}{modoLedger && l.area_atual_nome ? ` · ${l.area_atual_nome}` : ''}</span>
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