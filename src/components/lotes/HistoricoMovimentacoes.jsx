import { getApiErrorMessage } from "@/apis/_core/ApiError";
import DicaTocavel from "@/components/common/DicaTocavel";
import { descreverLinhasDoMovimento, idsDeLotesDoMovimento, idsDeMatrizesDoMovimento } from "@/domain/lotes/manejoRebanho";
import React from "react";
import {
  Card as CardUi,
  CardContent as CardContentUi,
  CardHeader as CardHeaderUi,
  CardTitle as CardTitleUi,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { normalizeText, getJuncaoLotesSnapshot } from "../utils/pecuariaUtils";
import {
  MENSAGEM_JUNCAO_LEGADA,
  MENSAGEM_LEGADO_SEM_PROVA,
  ehMovimentoCancelado,
  motivoSemCancelamento,
  tipoTemExclusao,
} from "@/domain/lotes/situacaoMovimento";
import ExcluirMovimentacao from "./ExcluirMovimentacao";
import MovimentacoesNoAparelho from "./MovimentacoesNoAparelho";
import { useLancLoteDialogo } from "./LancamentoLoteUi";
import { getMapaCachedData, refreshMapaCacheEntry } from "@/services/mapaCacheService";
import { LIMITE_CACHE_MOVIMENTACOES, estaOnline, usePaginasDoHistorico } from "./usePaginasDoHistorico";
import { nomeDaAreaDoMovimento } from "@/domain/lotes/movimentacaoLote";
import {
  ESCOPO_AREA,
  ESCOPO_LOTES,
  chaveDeRegistro,
  chaveDoMovimento,
  entradasNaArea,
  filtrarRegistrosDeLote,
  fluxoNaArea,
  rotuloDoFluxo,
  idDoGrupoDoRegistro,
  ordenarItensDoHistorico,
  recortarPelaFronteira,
} from "@/domain/lotes/historicoMovimentacoes";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { linhasParaContar } from "@/domain/suplementacao/passagensDoCocho";
import { casasDaEmpresa, comSimbolo, dataHoraNaTela, dataNaTela, juntarData, numeroNaTela } from "@/lib/regional/formato";
import { t, textoEmPortugues, tn } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

// `ui/card` é forwardRef sem tipos de props: o checkJs não enxerga `children`.
/** @type {React.ComponentType<any>} */ const Card = CardUi;
/** @type {React.ComponentType<any>} */ const CardContent = CardContentUi;
/** @type {React.ComponentType<any>} */ const CardHeader = CardHeaderUi;
/** @type {React.ComponentType<any>} */ const CardTitle = CardTitleUi;
/** Dentro do diálogo: sem cartão (D-PROD-117). @param {{ children?: React.ReactNode }} props */
const MolduraSimples = ({ children }) => <div className="mk-hist">{children}</div>;
/** @param {{ children?: React.ReactNode, className?: string }} props */
const CorpoSimples = ({ children }) => <div className="mk-hist__corpo">{children}</div>;

/** O tipo gravado (chave) no idioma da tela; tipo fora da lista aparece como veio. */
const ROTULO_DO_TIPO = Object.freeze(/** @type {Record<string, string>} */ ({
  get "Transferência de Área"() { return t("livestock.transferenciaDeArea", "Transferência de Área"); },
  get "Morte"() { return t("livestock.morte", "Morte"); },
  get "Nascimento"() { return t("livestock.nascimento", "Nascimento"); },
  get "Abate"() { return t("maps.abate", "Abate"); },
  get "Mudança de Categoria"() { return t("livestock.mudancaDeCategoria", "Mudança de Categoria"); },
  get "Pesagem"() { return t("livestock.pesagem", "Pesagem"); },
  get "Renomear Lote"() { return t("livestock.renomearLote2", "Renomear Lote"); },
  get "Junção de Lotes"() { return t("livestock.juncaoDeLotes", "Junção de Lotes"); },
  get "Identificador"() { return t("livestock.identificador", "Identificador"); },
  get "Nutrição"() { return t("livestock.nutricao", "Nutrição"); },
  get "Medicamento"() { return t("livestock.medicamento", "Medicamento"); },
  get "Sanidade"() { return t("livestock.sanidade", "Sanidade"); },
  get "Vacinação"() { return t("livestock.vacinacao", "Vacinação"); },
  get "Vermifugação"() { return t("livestock.vermifugacao", "Vermifugação"); },
  get "Tratamento"() { return t("livestock.tratamento", "Tratamento"); },
  get "Inseminação"() { return t("livestock.inseminacao", "Inseminação"); },
  get "Exame"() { return t("livestock.exame", "Exame"); },
}));



const getTime = (value) => new Date(value).getTime() || 0;
const normalize = (value) => normalizeText(value);


const formatDateOnly = (value) => {
  const raw = String(value || '');
  if (!raw) return '-';
  const datePart = raw.includes('T') ? raw.split('T')[0] : raw;
  const [year, month, day] = datePart.split('-');
  if (!year || !month || !day) return dataNaTela(new Date(value));
  return juntarData(day, month, year);
};

const formatHistoricoObservacoes = (item) => {
  const observacoes = item?.observacoes || '';
  const motivo = item?.raw?.motivo || item?.tipo_exibicao || '';

  if (motivo === 'Junção de Lotes') {
    const snapshot = getJuncaoLotesSnapshot(observacoes);
    if (snapshot?.length) {
      const origens = snapshot.map((lote) => `${lote.nome}(${numeroNaTela(Number(lote.quantidade_cabecas || 0))})`).join(' + ');
      const total = snapshot.reduce((sum, lote) => sum + Number(lote.quantidade_cabecas || 0), 0);
      return `[JUNCAO_LOTES] ${origens} => ${item.lote}(${numeroNaTela(total)})`;
    }
  }

  return observacoes.replace(/\b\d+\.\d+\b/g, (match) => {
    const number = Number(match);
    return Number.isNaN(number)
      ? match
      : numeroNaTela(number, { minimumFractionDigits: match.split('.')[1]?.length || 0, maximumFractionDigits: match.split('.')[1]?.length || 0 });
  });
};

/**
 * Correção de lançamento pelo histórico (D-PROD-110): a única ação é
 * `ExcluirMovimentacao` — exclusão definitiva, server-side, só online, que
 * apaga o fato inteiro ou nada. Não há edição de movimento confirmado. O
 * servidor segue recusando DELETE/PATCH genéricos de movimentação.
 */

/*
 * No mapa só existe EXCLUSÃO (pedido do proprietário): o texto de quando a ação
 * não aparece vem do domínio (`motivoSemCancelamento`, que outros fluxos e
 * testes usam com as palavras de lá) e é dito aqui em termos de exclusão.
 */
const TEXTO_SEM_EXCLUSAO = new Map([
  [MENSAGEM_LEGADO_SEM_PROVA, () => t("livestock.registroAntigoSemComprovacaoIndividualDeEfeitoExclusao", "Registro antigo sem comprovação individual de efeito — exclusão indisponível")],
  [MENSAGEM_JUNCAO_LEGADA, () => t("livestock.juncaoAntigaFeitaPeloNavegadorSemComprovacaoDe", "Junção antiga, feita pelo navegador sem comprovação de efeito — não pode ser excluída com segurança")],
  ['Cancelamento não disponível para este tipo.', () => t("livestock.exclusaoNaoDisponivelParaEsteTipo", "Exclusão não disponível para este tipo.")],
]);
/** Motivo (em termos de exclusão) de um movimento ativo sem a ação; nunca fala em cancelamento. */
export const motivoSemExclusao = (mov) => {
  const texto = motivoSemCancelamento(mov);
  if (!texto) return null;
  const emPortugues = textoEmPortugues(texto);
  const traduzido = TEXTO_SEM_EXCLUSAO.get(emPortugues);
  if (traduzido) return traduzido();
  return /cancel|estorn/i.test(emPortugues) ? t("livestock.exclusaoNaoDisponivelParaEsteRegistro", "Exclusão não disponível para este registro.") : texto;
};

const formatDateTime = (iso) => {
  const d = new Date(iso || '');
  if (Number.isNaN(d.getTime())) return null;
  return dataHoraNaTela(d, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/** "Ocorrência" do card: o dia do fato, ou a ausência dita com todas as letras. */
const textoDaOcorrencia = (dia) => (dia ? formatDateOnly(dia) : t("livestock.dataDaOcorrenciaNaoInformada", "Data da ocorrência não informada"));

const movimentoComoItem = (mov, areasRaw, doServidor) => {
  const ordem = chaveDoMovimento(mov, { doServidor });
  return {
  ordem,
  ocorrencia: ordem.oc,
  registrado_em: ordem.reg,
  uniqueId: `mov-${mov.id}`,
  source: 'movimentacao',
  sourceLabel: t("livestock.movimentacao", "Movimentação"),
  id: mov.id,
  lote: mov.lote,
  lote_key: mov.lote_id || normalize(mov.lote),
  legado: !mov.lote_id,
  data_evento: mov.data_movimentacao,
  created_at: mov.created_date || mov.data_movimentacao,
  tipo: mov.tipo,
  tipo_exibicao: mov.motivo || mov.tipo,
  quantidade: mov.quantidade_animais,
  peso_medio: mov.peso_medio,
  observacoes: mov.observacoes,
  area_origem_nome: nomeDaAreaDoMovimento(mov.area_origem_nome, mov.area_origem_id, areasRaw),
  area_destino_nome: nomeDaAreaDoMovimento(mov.area_destino_nome, mov.area_destino_id, areasRaw),
  area_destino_id: mov.area_destino_id,
  // R2B-P1 (D-PROD-101): movimento agregado mostra cada linha (quantidade, categorias, pesos).
  linhas_descritas: descreverLinhasDoMovimento(mov),
  participantes: idsDeLotesDoMovimento(mov),
  matrizes: idsDeMatrizesDoMovimento(mov),
  raw: mov,
  };
};

export default function HistoricoMovimentacoes({ lotes = [], lotesIds = [], areaId }) {
  // Tenant-aware (D-PROD-25): descarta seleção salva de outro tenant.
  const empresaSelecionadaId = useEmpresaSelecionadaId();
  const queryClient = useQueryClient();
  const [escopo, setEscopo] = React.useState(areaId ? ESCOPO_AREA : ESCOPO_LOTES);

  // Lotes em foco: os registros; ou só nomes, para quem chama sem os objetos.
  const lotesEmFoco = React.useMemo(() => {
    const comObjeto = lotes.filter((item) => item && (item.id || item.nome));
    return comObjeto.length > 0 ? comObjeto : lotesIds.filter(Boolean).map((nome) => ({ nome }));
  }, [lotes, lotesIds]);
  const loteIds = React.useMemo(() => lotesEmFoco.map((l) => l.id).filter(Boolean), [lotesEmFoco]);
  const loteNomes = React.useMemo(() => [...new Set(lotesEmFoco.map((l) => l.nome).filter(Boolean))], [lotesEmFoco]);
  const escopoEfetivo = escopo === ESCOPO_AREA && areaId ? ESCOPO_AREA : ESCOPO_LOTES;
  const chaveLotes = `${loteIds.join('|')}#${loteNomes.join('|')}`;

  const contexto = React.useMemo(
    () => ({ empresaId: empresaSelecionadaId, escopo: escopoEfetivo, areaId: areaId ?? null, lotes: lotesEmFoco }),
    [empresaSelecionadaId, escopoEfetivo, areaId, lotesEmFoco]
  );
  const consultaHabilitada =
    !!empresaSelecionadaId && (escopoEfetivo === ESCOPO_AREA ? !!areaId : loteIds.length > 0 || loteNomes.length > 0);

  // Movimentações: servidor paginado; offline (ou servidor fora com cache) → cache, dito como cache.
  const { query: movimentacoesQuery, primeiraPagina, origem, doServidorH2, movimentacoesCarregadas } = usePaginasDoHistorico({
    empresaId: empresaSelecionadaId,
    escopo: escopoEfetivo,
    areaId,
    loteIds,
    loteNomes,
    chaveLotes,
    contexto,
    habilitada: consultaHabilitada,
  });

  // Demais fontes do histórico: cache do mapa, atualizado sob a política dele
  // (intervalo mínimo e cooldown). Sem invalidar a própria query — era o loop.
  const registrosQuery = useQuery({
    queryKey: ['historico-registros-lote', empresaSelecionadaId],
    networkMode: 'always',
    queryFn: async () => {
      const ler = (chave) =>
        estaOnline() ? refreshMapaCacheEntry(chave, empresaSelecionadaId) : getMapaCachedData(chave, empresaSelecionadaId);
      const [suplementacoes, eventosSuplementacao, medicamentos, sanidades, manejosTecnicos, areas] = await Promise.all(
        ['suplementacaoLote', 'eventosSuplementacao', 'aplicacaoMedicamento', 'eventoSanitario', 'manejoTecnico', 'areas'].map(
          async (chave) => (await ler(chave)) || []
        )
      );
      return { suplementacoes, eventosSuplementacao, medicamentos, sanidades, manejosTecnicos, areas };
    },
    enabled: !!empresaSelecionadaId,
  });

  // Operação do mapa (movimentação, pesagem, morte…) avisa por evento: refaz o histórico.
  React.useEffect(() => {
    const aoAtualizarMapa = () => {
      queryClient.invalidateQueries({ queryKey: ['historico-movimentacoes'] });
      queryClient.invalidateQueries({ queryKey: ['historico-registros-lote'] });
      // Manejo/exclusão pode mudar a elegibilidade dos outros movimentos: marca como velha;
      // só os cards visíveis reconsultam (com o limite de concorrência), sem laço.
      queryClient.invalidateQueries({ queryKey: ['elegibilidade-exclusao-movimentacao'] });
    };
    window.addEventListener('atualizar-mapa', aoAtualizarMapa);
    return () => window.removeEventListener('atualizar-mapa', aoAtualizarMapa);
  }, [queryClient]);

  // No mapa só existe exclusão: o movimento antigo com `situacao: 'cancelado'`
  // (R2A, D-PROD-99) não aparece. O dado segue no banco e na auditoria, e a
  // lógica do histórico (entradas na área, fronteira da paginação) continua
  // usando todos os movimentos carregados; só a exibição e as contagens mudam.
  const movimentacoesVisiveis = React.useMemo(
    () => movimentacoesCarregadas.filter((mov) => !ehMovimentoCancelado(mov)),
    [movimentacoesCarregadas]
  );
  const ocultasCarregadas = movimentacoesCarregadas.length - movimentacoesVisiveis.length;

  const registros = registrosQuery.data;
  const haMaisPaginas = !!movimentacoesQuery.hasNextPage;

  const areasRaw = registros?.areas ?? [];
  const areaNome = areaId ? areasRaw.find((a) => a.id === areaId)?.nome || lotesEmFoco[0]?.area_atual_nome || '' : '';

  const historico = React.useMemo(() => {
    const movimentacoes = movimentacoesVisiveis.map((mov) => movimentoComoItem(mov, areasRaw, doServidorH2));
    if (!registros) return { itens: ordenarItensDoHistorico(movimentacoes), adiados: 0, outrasFontes: 0 };

    const entradas = escopoEfetivo === ESCOPO_AREA ? entradasNaArea(movimentacoesCarregadas, contexto) : undefined;
    const eventosPorId = new Map((registros.eventosSuplementacao || []).map((e) => [e.id, e]));
    const eventoTocaArea = (item) => {
      const evento = eventosPorId.get(item.suplementacao_evento_id);
      if (!evento || (!evento.area_id && !Array.isArray(evento.area_ids))) return null;
      return evento.area_id === areaId || (Array.isArray(evento.area_ids) && evento.area_ids.includes(areaId));
    };
    const comoLegado = (vinculo) => vinculo === 'nome';
    const comOrdem = (dataDoFato, criadoEm, id) => {
      const ordem = chaveDeRegistro(dataDoFato, criadoEm, id);
      return { ordem, ocorrencia: ordem.oc, registrado_em: ordem.reg };
    };

    const suplementacoes = filtrarRegistrosDeLote({
      // D-PROD-440: as passagens do mesmo grupo no mesmo ciclo do cocho viram um item só (cabeças sem dobra).
      registros: linhasParaContar(registros.suplementacoes),
      loteId: idDoGrupoDoRegistro,
      loteNome: (r) => r.lote_nome,
      criadoEm: (r) => r.created_date || r.data_lancamento,
      tocaArea: eventoTocaArea,
      contexto,
      entradas,
    }).map(({ registro: item, vinculo }) => ({
      uniqueId: `supl-${item.id}`,
      ...comOrdem(item.data_lancamento, item.created_date, `supl-${item.id}`),
      source: 'suplementacao',
      sourceLabel: t("livestock.nutricao", "Nutrição"),
      lote: item.lote_nome,
      lote_key: idDoGrupoDoRegistro(item) || normalize(item.lote_nome),
      legado: comoLegado(vinculo),
      data_evento: item.data_lancamento,
      created_at: item.created_date || item.data_lancamento,
      tipo: 'Nutrição',
      tipo_exibicao: 'Nutrição',
      quantidade: item.cabecas_na_area,
      observacoes: `${item.produto || t("livestock.produto", "Produto")} • ${t("livestock.consumoPeriodoKgKgCabDia", "Consumo período: {{consumo}} kg • {{porCabeca}} kg/cab/dia", { consumo: (item.consumo_total_lote_periodo_kg || 0).toFixed(1), porCabeca: (item.consumo_por_cabeca_dia_kg || 0).toFixed(3) })} • ${item.dias_periodo ? t("livestock.diaS", "{{dias}} dia(s)", { dias: item.dias_periodo }) : t("livestock.emAberto", "Em aberto")}`,
      canEdit: false,
    }));

    const medicamentos = filtrarRegistrosDeLote({
      registros: registros.medicamentos,
      loteId: idDoGrupoDoRegistro,
      loteNome: (r) => r.lote_nome,
      criadoEm: (r) => r.created_date || r.data_aplicacao,
      contexto,
      entradas,
    }).map(({ registro: item, vinculo }) => ({
      uniqueId: `med-${item.id}`,
      ...comOrdem(item.data_aplicacao, item.created_date, `med-${item.id}`),
      source: 'medicamento',
      sourceLabel: t("livestock.medicamento", "Medicamento"),
      lote: item.lote_nome,
      lote_key: idDoGrupoDoRegistro(item) || normalize(item.lote_nome),
      legado: comoLegado(vinculo),
      data_evento: item.data_aplicacao,
      created_at: item.created_date || item.data_aplicacao,
      tipo: 'Medicamento',
      tipo_exibicao: 'Medicamento',
      quantidade: item.quantidade_animais,
      observacoes: `${item.produto_nome || t("livestock.medicamento", "Medicamento")} • ${t("livestock.porAnimalCustoTotal", "{{quantidade}} {{unidade}} por animal • Custo total {{custo}}", { quantidade: item.quantidade_aplicada || 0, unidade: item.unidade_medida || '', custo: comSimbolo((item.custo_total || 0).toFixed(casasDaEmpresa())) })}`,
      canEdit: false,
    }));

    const sanidades = filtrarRegistrosDeLote({
      registros: registros.sanidades,
      loteId: idDoGrupoDoRegistro,
      loteNome: (r) => r.lote,
      criadoEm: (r) => r.created_date || r.data_evento,
      contexto,
      entradas,
    }).map(({ registro: item, vinculo }) => ({
      uniqueId: `san-${item.id}`,
      ...comOrdem(item.data_evento, item.created_date, `san-${item.id}`),
      source: 'sanidade',
      sourceLabel: t("livestock.sanidade", "Sanidade"),
      lote: item.lote,
      lote_key: idDoGrupoDoRegistro(item) || normalize(item.lote),
      legado: comoLegado(vinculo),
      data_evento: item.data_evento,
      created_at: item.created_date || item.data_evento,
      tipo: 'Sanidade',
      tipo_exibicao: item.tipo_evento || 'Sanidade',
      observacoes: `${item.produto_usado || t("livestock.semProduto", "Sem produto")}${item.dosagem ? ` • ${item.dosagem}` : ''}${item.observacoes ? ` • ${item.observacoes}` : ''}`,
      canEdit: false,
    }));

    const manejosTecnicos = filtrarRegistrosDeLote({
      registros: registros.manejosTecnicos,
      loteId: idDoGrupoDoRegistro,
      loteNome: (r) => r.nome_lote,
      criadoEm: (r) => r.created_date || r.data_evento,
      contexto,
      entradas,
    }).map(({ registro: item, vinculo }) => ({
      uniqueId: `mt-${item.id}`,
      ...comOrdem(item.data_evento, item.created_date, `mt-${item.id}`),
      source: 'manejo_tecnico',
      sourceLabel: t("livestock.manejoTecnico", "Manejo Técnico"),
      lote: item.nome_lote,
      lote_key: idDoGrupoDoRegistro(item) || normalize(item.nome_lote),
      legado: comoLegado(vinculo),
      data_evento: item.data_evento,
      created_at: item.created_date || item.data_evento,
      tipo: item.tipo_evento,
      tipo_exibicao: item.subtipo_manejo || item.tipo_evento,
      quantidade: item.quantidade_animais,
      observacoes: item.observacoes,
      canEdit: false,
    }));

    // Outras fontes vêm do cache do aparelho (sem endpoint agregado): entram na
    // mesma ordem, mas só até o último movimento carregado enquanto houver páginas.
    const outras = [...suplementacoes, ...medicamentos, ...sanidades, ...manejosTecnicos];
    // A fronteira é a do último movimento CARREGADO (visível ou não): é ela que diz até onde a página chegou.
    const ordenadasMovs = ordenarItensDoHistorico(
      movimentacoesCarregadas.map((mov) => ({ ordem: chaveDoMovimento(mov, { doServidor: doServidorH2 }) }))
    );
    const fronteira = haMaisPaginas && ordenadasMovs.length ? ordenadasMovs[ordenadasMovs.length - 1].ordem : null;
    const { visiveis, adiados } = recortarPelaFronteira(outras, fronteira);
    return { itens: ordenarItensDoHistorico([...movimentacoes, ...visiveis]), adiados, outrasFontes: outras.length };
  }, [movimentacoesCarregadas, movimentacoesVisiveis, registros, areasRaw, contexto, escopoEfetivo, areaId, haMaisPaginas, doServidorH2]);

  /** @type {any[]} */
  const historicoVisivel = historico.itens;

  // O total do servidor inclui os movimentos que o mapa não mostra: desconta os já carregados.
  const totalServidor =
    origem === 'servidor' && typeof primeiraPagina?.total === 'number' ? Math.max(primeiraPagina.total - ocultasCarregadas, movimentacoesVisiveis.length) : null;
  const carregando = consultaHabilitada && (movimentacoesQuery.isPending || (registrosQuery.isPending && !!empresaSelecionadaId));
  const titulo =
    escopoEfetivo === ESCOPO_AREA
      ? t("livestock.historicoDaArea", "Histórico da Área{{valor}}", { valor: areaNome ? ` ${areaNome}` : '' })
      : (loteNomes.length > 1 ? t("livestock.historicoDosLotes", "Histórico dos Lotes") : t("livestock.historicoDoLote", "Histórico do Lote"));

  // D-PROD-117: dentro do diálogo do lote (LancLoteDialogo) o título vai para o
  // cabeçalho do diálogo — um cabeçalho só, sem cartão dentro.
  const noDialogo = useLancLoteDialogo();
  const temLista = !carregando && historicoVisivel.length > 0;
  const tituloComContagem = `${titulo}${temLista ? ` (${historicoVisivel.length})` : ''}`;
  React.useEffect(() => {
    if (!noDialogo) return undefined;
    noDialogo.setTitulo(tituloComContagem);
    return () => noDialogo.setTitulo(null);
  }, [noDialogo, tituloComContagem]);
  const Moldura = noDialogo ? MolduraSimples : Card;
  const Corpo = noDialogo ? CorpoSimples : CardContent;

  const seletorDeEscopo = areaId && lotesEmFoco.length > 0 && (
    <div className="flex gap-1" role="group" aria-label={t("livestock.escopoDoHistorico", "Escopo do histórico")}>
      {[
        [ESCOPO_AREA, t("activities.area", "Área")],
        [ESCOPO_LOTES, t("livestock.lotesAtuais", "Lotes atuais")],
      ].map(([valor, rotulo]) => (
        <Button
          key={valor}
          type="button"
          size="sm"
          variant={escopoEfetivo === valor ? 'default' : 'outline'}
          className="ds-botao--secundario h-7 px-2.5 text-[11px]"
          aria-pressed={escopoEfetivo === valor}
          onClick={() => setEscopo(valor)}
        >
          {rotulo}
        </Button>
      ))}
    </div>
  );

  const cabecalho = (contagem) => noDialogo ? (
    <div className="mk-hist__barra">
      {seletorDeEscopo}
      <p className="mk-hist__desc">
        {escopoEfetivo === ESCOPO_AREA
          ? t("livestock.entradasSaidasEManejosRegistradosNestaArea", "Entradas, saídas e manejos registrados nesta área, inclusive de lotes que já saíram.")
          : t("livestock.registrosDosLotesDestaAreaPeloIdentificador", "Registros dos lotes desta área pelo identificador, em qualquer área por onde passaram.")}
      </p>
    </div>
  ) : (
    <CardHeader className="bg-[var(--ds-superficie-suave)] border-b py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-sm font-semibold">
          {titulo}
          {contagem !== null ? ` (${contagem})` : ''}
        </CardTitle>
        {seletorDeEscopo}
      </div>
      <p className="text-[11px] text-[color:var(--ds-texto-2)]">
        {escopoEfetivo === ESCOPO_AREA
          ? t("livestock.entradasSaidasEManejosRegistradosNestaArea", "Entradas, saídas e manejos registrados nesta área, inclusive de lotes que já saíram.")
          : t("livestock.registrosDosLotesDestaAreaPeloIdentificador", "Registros dos lotes desta área pelo identificador, em qualquer área por onde passaram.")}
      </p>
    </CardHeader>
  );

  const avisoDeOrigem = origem === 'cache' && (
    <div role="status" className="mx-2 mt-2 rounded-[var(--ds-r-campo)] border border-[color:var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] px-2 py-1.5 text-[11px] text-[color:var(--ds-aviso-texto)]">
      {primeiraPagina?.falha
        ? t("livestock.naoFoiPossivelConsultarOServidor", "Não foi possível consultar o servidor ({{falha}}). ", { falha: primeiraPagina.falha })
        : t("livestock.semConexao", "Sem conexão. ")}
      <strong>{t("livestock.historicoOfflineParcial", "Histórico offline parcial")}</strong>{tn("livestock.movimentacoesSalvasNesteAparelho", { one: ": {{count}} movimentação salva neste aparelho", other: ": {{count}} movimentações salvas neste aparelho" }, { count: movimentacoesVisiveis.length })}
      {formatDateTime(primeiraPagina?.atualizadoEm) ? t("livestock.atualizadoEm", ", atualizado em {{atualizadoEm}}", { atualizadoEm: formatDateTime(primeiraPagina.atualizadoEm) }) : t("livestock.semDataDeAtualizacao", ", sem data de atualização")}
      {t("livestock.copiaParcialOrdenadaPelasDatasDisponiveisNo", "; cópia parcial ordenada pelas datas disponíveis no aparelho (data da ocorrência gravada e hora de cadastro), que pode diferir da ordem do servidor; podem estar desatualizadas")}
      {primeiraPagina?.brutos >= LIMITE_CACHE_MOVIMENTACOES
        ? t("livestock.eLimitadasAsMaisRecentesDaConta", " e limitadas às {{LIMITE_CACHE_MOVIMENTACOES}} mais recentes da conta", { LIMITE_CACHE_MOVIMENTACOES })
        : ''}
      {t("livestock.aListaSeraAtualizadaQuandoAConexao", ". A lista será atualizada quando a conexão voltar.")}
    </div>
  );

  const avisoDeCobertura = historico.outrasFontes > 0 && (
    <div role="note" data-testid="aviso-cobertura" className="mx-2 mt-2 rounded-[var(--ds-r-campo)] border border-[color:var(--ds-linha)] bg-[var(--ds-superficie-suave)] px-2 py-1.5 text-[11px] text-[color:var(--ds-texto-2)]">
      {t("livestock.nutricaoMedicamentosSanidadeEManejoTecnicoVem", "Nutrição, medicamentos, sanidade e manejo técnico vêm dos registros salvos neste aparelho e são ordenados junto com as movimentações carregadas.")}
      {historico.adiados > 0
        ? t("livestock.registrosMaisAntigosAparecemAoCarregarMais", { one: " {{count}} registro mais antigo aparece ao carregar mais movimentações.", other: " {{count}} registros mais antigos aparecem ao carregar mais movimentações." }, { count: historico.adiados })
        : ''}
    </div>
  );

  // Contagem e "Carregar mais": contam só o que aparece no mapa.
  const rodapeDaLista = (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-2 text-[11px] text-[color:var(--ds-texto-2)]">
        <span>
          {origem === 'servidor' && totalServidor !== null
            ? t("livestock.movimentacoesDe", "Movimentações: {{nMovimentacoesVisiveis}} de {{totalServidor}}", { nMovimentacoesVisiveis: movimentacoesVisiveis.length, totalServidor })
            : t("livestock.movimentacoesEmCache", "Movimentações em cache: {{nMovimentacoesVisiveis}}", { nMovimentacoesVisiveis: movimentacoesVisiveis.length })}
        </span>
        {movimentacoesQuery.hasNextPage && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 text-xs"
            disabled={movimentacoesQuery.isFetchingNextPage}
            onClick={() => movimentacoesQuery.fetchNextPage()}
          >
            {movimentacoesQuery.isFetchingNextPage ? t("common.carregando2", "Carregando...") : t("livestock.carregarMais", "Carregar mais")}
          </Button>
        )}
      </div>
      {movimentacoesQuery.isFetchNextPageError && (
        <div role="alert" className="px-1 pt-1 text-[11px] text-[color:var(--ds-erro)]">
          {tn("livestock.naoFoiPossivelCarregarAProximaPagina", "Não foi possível carregar a próxima página. {{error}}", { error: getApiErrorMessage(movimentacoesQuery.error, '') })}
        </div>
      )}
    </>
  );

  // D-PROD-429: o que ainda está só neste aparelho aparece no topo, com "Enviar agora" e "Excluir".
  const noAparelho = <MovimentacoesNoAparelho areaId={escopoEfetivo === ESCOPO_AREA ? areaId : null} lotesIds={loteIds} />;

  if (carregando) {
    return (
      <Moldura>
        {cabecalho(null)}
        {noAparelho}
        <Corpo className="p-4">
          <div role="status" className="text-center text-sm text-[color:var(--ds-texto-2)]">{t("livestock.carregandoHistorico", "Carregando histórico...")}</div>
        </Corpo>
      </Moldura>
    );
  }

  if (movimentacoesQuery.isError && movimentacoesCarregadas.length === 0) {
    return (
      <Moldura>
        {cabecalho(null)}
        {noAparelho}
        <Corpo className="p-4">
          <div role="alert" className="space-y-2 py-6 text-center text-sm text-[color:var(--ds-texto-2)]">
            <div>{t("livestock.naoFoiPossivelCarregarOHistorico", "Não foi possível carregar o histórico.")}</div>
            <div className="text-[11px] text-[color:var(--ds-texto-2)]">{getApiErrorMessage(movimentacoesQuery.error, t("livestock.tenteNovamenteEmInstantes", "Tente novamente em instantes."))}</div>
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => movimentacoesQuery.refetch()}>
              {t("common.tentarNovamente", "Tentar novamente")}
            </Button>
          </div>
        </Corpo>
      </Moldura>
    );
  }

  if (historicoVisivel.length === 0) {
    const semCacheNoAparelho = origem === 'cache' && !primeiraPagina?.atualizadoEm;
    return (
      <Moldura>
        {cabecalho(null)}
        {noAparelho}
        {avisoDeOrigem}
        <Corpo className="p-4">
          <div className="text-center py-8 text-[color:var(--ds-texto-2)] text-sm">
            {semCacheNoAparelho
              ? t("livestock.esteAparelhoAindaNaoTemMovimentacoesSalvas", "Este aparelho ainda não tem movimentações salvas para consulta sem conexão.")
              : t("livestock.nenhumLancamentoEncontrado2", "Nenhum lançamento encontrado")}
          </div>
          {/* Página só com registros que o mapa não mostra: o "Carregar mais" continua aqui. */}
          {movimentacoesQuery.hasNextPage && rodapeDaLista}
        </Corpo>
      </Moldura>
    );
  }

  return (
    <>
      <Moldura>
        {cabecalho(historicoVisivel.length)}
        {noAparelho}
        {avisoDeOrigem}
        {avisoDeCobertura}
        <Corpo className="p-2">
          <div className={noDialogo ? "mk-hist__lista" : "max-h-[500px] overflow-y-auto space-y-2"}>
            {historicoVisivel.map((item) => {
              const tipoExibicao = item.tipo_exibicao || item.tipo;

              const tipoFluxo = item.source === 'movimentacao' ? rotuloDoFluxo(fluxoNaArea(item.raw, escopoEfetivo === ESCOPO_AREA ? areaId : null)) : item.sourceLabel;

              return (
                <div key={item.uniqueId} className="border rounded-[var(--ds-r-card)] p-2.5 space-y-1 border-[color:var(--ds-linha)] hover:bg-[var(--ds-superficie-suave)]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="inline-flex items-center rounded-[var(--ds-r-pill)] border px-2.5 py-0.5 font-semibold text-[length:var(--ds-t-mini)] text-[color:var(--ds-texto)] border-[color:var(--ds-borda)] bg-[var(--ds-superficie)]">
                          {item.ocorrencia ? formatDateOnly(item.ocorrencia) : t("livestock.semData", "Sem data")}
                        </span>
                        <Badge variant="outline" className="text-[length:var(--ds-t-mini)] text-[color:var(--ds-texto)] border-[color:var(--ds-borda)] bg-[var(--ds-superficie)]">
                          {ROTULO_DO_TIPO[tipoExibicao] ?? mostrarGravado(tipoExibicao)}
                        </Badge>
                        <Badge variant="outline" className="text-[length:var(--ds-t-mini)] text-[color:var(--ds-texto)] border-[color:var(--ds-borda)] bg-[var(--ds-superficie)]">
                          {tipoFluxo}
                        </Badge>
                        {item.legado && (
                          <span className="inline-flex items-center">
                            <Badge variant="outline" className="text-[length:var(--ds-t-mini)] text-[color:var(--ds-aviso-texto)] border-[color:var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)]">
                              {t("livestock.vinculoPeloNome", "Vínculo pelo nome")}
                            </Badge>
                            {/* D-PROD-568 (item 13): a explicação abre no toque (antes só no `title`). */}
                            <DicaTocavel titulo={t("livestock.vinculoPeloNome", "Vínculo pelo nome")} dica={t("livestock.registroAntigoSemIdentificadorDeLoteVinculo", "Registro antigo sem identificador de lote: vínculo feito pelo nome.")} />
                          </span>
                        )}
                      </div>

                      <div className="text-xs font-semibold text-[color:var(--ds-texto)]">{item.lote || t("livestock.semLote", "Sem lote")}</div>

                      <div className="space-y-0.5 text-[length:var(--ds-t-mini)] text-[color:var(--ds-texto-2)]">
                        {!!item.quantidade && <div><strong>{t("livestock.quantidade2", "Quantidade:")}</strong> {item.quantidade} cab</div>}
                        <div data-testid="ocorrencia"><strong>{t("livestock.ocorrencia", "Ocorrência:")}</strong> {textoDaOcorrencia(item.ocorrencia)}</div>
                        <div data-testid="registrado-em"><strong>{t("livestock.registradoEm", "Registrado em:")}</strong> {formatDateTime(item.registrado_em) || t("livestock.naoInformado", "não informado")}</div>
                        {item.tipo === 'Transferência de Área' && (
                          <div><strong>{t("livestock.trajeto2", "Trajeto:")}</strong> {item.area_origem_nome || '-'} → {item.area_destino_nome || '-'}</div>
                        )}
                        {!!item.peso_medio && <div><strong>{t("livestock.pesoMedio", "Peso médio:")}</strong> {item.peso_medio} kg</div>}
                        {item.linhas_descritas?.length > 0 && (
                          <ul className="list-disc pl-4 space-y-0.5 break-words" data-testid="linhas-do-manejo">
                            {item.linhas_descritas.map((texto, i) => <li key={i}>{texto}</li>)}
                          </ul>
                        )}
                        {item.participantes?.length > 1 && <div><strong>{t("livestock.lotesEnvolvidos", "Lotes envolvidos:")}</strong> {item.participantes.length}</div>}
                        {item.matrizes?.length > 0 && (
                          <div data-testid="matrizes-do-nascimento"><strong>{t("livestock.lotesDeMatrizesDaCategoriaNaArea", "Lotes de matrizes da categoria na área:")}</strong> {tn("livestock.referenciaDaCategoriaNaoIdentificaAMae", "{{nMatrizes}} (referência da categoria; não identifica a mãe individual)", { nMatrizes: item.matrizes.length })}</div>
                        )}
                        <div><strong>{t("livestock.origem", "Origem:")}</strong> {item.sourceLabel}</div>
                        {!!item.observacoes && <div className="break-words"><strong>{t("livestock.detalhes", "Detalhes:")}</strong> {formatHistoricoObservacoes(item)}</div>}
                        {item.source === 'suplementacao' && (
                          <div className="text-[length:var(--ds-t-mini)] text-[color:var(--ds-texto-3)]">{t("livestock.nutricaoParaExcluirUseOHistoricoDo", "Nutrição: para excluir, use o histórico do cocho.")}</div>
                        )}
                        {item.source === 'movimentacao' && motivoSemExclusao(item.raw) && (
                          <div className="text-[length:var(--ds-t-mini)] text-[color:var(--ds-texto-3)]">{motivoSemExclusao(item.raw)}</div>
                        )}
                      </div>
                    </div>
                  </div>
                  {/* Ação no rodapé do card: estado (verificando/bloqueada/elegível) e motivo visíveis antes do clique. */}
                  {item.source === 'movimentacao' && origem === 'servidor' && tipoTemExclusao(item.raw) && (
                    <div className="border-t border-[color:var(--ds-linha)] pt-1.5">
                      <ExcluirMovimentacao movimento={item.raw} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {rodapeDaLista}
        </Corpo>
      </Moldura>
    </>
  );
}
