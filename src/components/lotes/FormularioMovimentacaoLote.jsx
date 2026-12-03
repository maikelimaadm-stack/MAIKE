import React, { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { ArrowDown, Calendar, ChevronDown, Lock, Search, X } from "lucide-react";
import MobileSheet from "@/components/common/MobileSheet";
import { listarTodosPontosSuplementacao } from "@/services/mapaService";
import { listarEventosSuplementacao } from "@/services/loteManejoService";
import useSetorAreas from "@/hooks/useSetorAreas";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { calcularDiasPeriodo } from "../utils/consumoUtils";
import { prepararFechamentoPeriodo } from "@/services/suplementacaoService";
import { getTodayLocalDate } from "../utils/pecuariaUtils";
import { LancLoteForm, LancLoteItens, LancLoteItem, LancLoteRodape, LancLoteAviso, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import B1Select from "@/components/cadastro/base1/B1Select";
import ToggleSwitch from "@/components/common/ToggleSwitch";
import LancField from "@/components/cadastro/base1/LancField";
import { notifyWarning, notifyError } from "@/lib/maikeNotify";

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;

/**
 * `podeLancarSuplementacao` (R4, PR #199): só quem tem "lançar suplementação"
 * fecha o consumo do cocho ou aproveita sobra no destino — o servidor recusa
 * (403) para os demais. Sem a permissão, o formulário NÃO oferece o fechamento:
 * avisa que o consumo continua aberto e segue para a movimentação.
 * Padrão `false` (o lado seguro).
 *
 * `categoriasManejo` (cache do mapa): o subícone de cada linha vem do código pela
 * Categoria de Manejo das posições (D-PROD-191).
 */
export default function FormularioMovimentacaoLote({ lotesOriginais, areaOrigem, areaDestinoPreSelecionada, onSubmit, onCancel, podeLancarSuplementacao = false, categoriasManejo = [] }) {
  const empresaSelecionadaId = localStorage.getItem('empresa_selecionada_id');
  const [loading, setLoading] = useState(false);
  const [etapa, setEtapa] = useState('verificacao'); // 'verificacao', 'confirmar_consumo', 'fechamento_consumo', 'movimentacao'
  const [eventosAbertos, setEventosAbertos] = useState([]);
  const [consumoAbertoSemPermissao, setConsumoAbertoSemPermissao] = useState(0);
  const [mostrarPerguntaConsumo, setMostrarPerguntaConsumo] = useState(false);
  const [mostrarPerguntaSobraDestino, setMostrarPerguntaSobraDestino] = useState(false);
  const [sobrasDestinoPendentes, setSobrasDestinoPendentes] = useState([]);
  const [movimentacaoAguardandoSobra, setMovimentacaoAguardandoSobra] = useState(null);
  const [sobraDestinoDecidida, setSobraDestinoDecidida] = useState(false);
  const [progresso, setProgresso] = useState({ show: false, atual: 0, total: 0, mensagem: '' });
  const { setores, areas, getAreasBySetor } = useSetorAreas(empresaSelecionadaId);

  const [formData, setFormData] = useState(() => {
    const areaDestino = areaDestinoPreSelecionada;

    // Agrupar lotes por categoria e pré-preencher movimentações
    const categoriasPorLote = lotesOriginais.reduce((acc, lote) => {
      const cat = lote.categoria?.toUpperCase() || 'SEM CATEGORIA';
      if (!acc[cat]) {
        acc[cat] = {
          categoria: cat,
          quantidade_total: 0,
          peso_medio: lote.peso_medio_kg || 0,
          lotes: []
        };
      }
      acc[cat].quantidade_total += lote.quantidade_cabecas || 0;
      acc[cat].lotes.push(lote);
      return acc;
    }, {});

    const movimentacoesPre = Object.values(categoriasPorLote).map((cat) => ({
      categoria: cat.categoria,
      quantidade: cat.quantidade_total,
      peso_medio: cat.peso_medio,
      quantidade_maxima: cat.quantidade_total,
      selecionada: true
    }));

    // Área de saída: priorizar areaOrigem, depois pegar do primeiro lote
    const areaSaidaId = areaOrigem?.id || lotesOriginais[0]?.area_atual_id || '';

    return {
      data_movimentacao: getTodayLocalDate(),
      mover_todos: 'sim',
      setor_saida_id: areaOrigem?.setor_id || '',
      area_saida_id: areaSaidaId,
      setor_entrada_id: '',
      area_entrada_id: areaDestino || '',
      movimentacoes: movimentacoesPre,
      sobras_cocho: {},
      sobras_destino_aproveitar: [],
      // Fechamentos CALCULADOS no passo do consumo; gravados só após a transferência (SUP-01).
      fechamentos_consumo: []
    };
  });
  const fechamentosPendentes = Array.isArray(formData.fechamentos_consumo) ? formData.fechamentos_consumo : [];

  React.useEffect(() => {
    if (!areaDestinoPreSelecionada) return;
    const areaDestino = areas.find((item) => item.id === areaDestinoPreSelecionada);
    setFormData((prev) => ({ ...prev, area_entrada_id: areaDestinoPreSelecionada, setor_entrada_id: areaDestino?.setor_id || prev.setor_entrada_id }));
  }, [areaDestinoPreSelecionada, areas]);

  React.useEffect(() => {
    const areaSaida = areas.find((item) => item.id === formData.area_saida_id);
    const areaEntrada = areas.find((item) => item.id === formData.area_entrada_id);
    setFormData((prev) => ({
      ...prev,
      setor_saida_id: areaSaida?.setor_id || prev.setor_saida_id,
      setor_entrada_id: areaEntrada?.setor_id || prev.setor_entrada_id,
    }));
  }, [areas, formData.area_saida_id, formData.area_entrada_id]);

  // D-PROD-430 (6): a saída já é conhecida (o pasto de onde se abriu ou o pasto do lote): não se pede de novo.
  // Os campos de saída só aparecem quando o lote não tem pasto.
  const origemFixa = Boolean(areaOrigem?.id || lotesOriginais[0]?.area_atual_id);
  const areaSaidaInfo = areas.find((item) => item.id === formData.area_saida_id) || areaOrigem || null;
  const setorSaidaInfo = setores.find((item) => item.id === (areaSaidaInfo?.setor_id || formData.setor_saida_id)) || null;
  const areasSaida = formData.setor_saida_id ? getAreasBySetor(formData.setor_saida_id) : [];
  const areasEntrada = formData.setor_entrada_id ? getAreasBySetor(formData.setor_entrada_id).filter((item) => item.id !== formData.area_saida_id) : [];

  const areasDestino = areas.filter((item) => item.id !== formData.area_saida_id);

  React.useEffect(() => {
    setSobraDestinoDecidida(false);
  }, [formData.area_entrada_id]);

  // Área de saída resolvida
  const areaSaidaResolvida = formData.area_saida_id || areaOrigem?.id || lotesOriginais[0]?.area_atual_id || '';

  // Verificar eventos abertos ao carregar
  React.useEffect(() => {
    const verificarEventosAbertos = async () => {
      if (!areaSaidaResolvida) return;
      // Trocou a área de saída: um fechamento calculado para a área anterior
      // não vale mais (nada dele foi gravado — SUP-01).
      setFormData((prev) => (prev.fechamentos_consumo?.length ? { ...prev, fechamentos_consumo: [] } : prev));

      try {
        const [todosPontos, todosEventos] = await Promise.all([
          listarTodosPontosSuplementacao(),
          listarEventosSuplementacao(),
        ]);

        const pontosById = todosPontos.reduce((acc, ponto) => {
          acc[ponto.id] = ponto;
          return acc;
        }, {});

        const abertos = todosEventos
          .filter((evento) => evento.empresa_id === empresaSelecionadaId)
          .filter((evento) => evento.dias_periodo === null || evento.dias_periodo === undefined)
          .filter((evento) => evento.area_id === areaSaidaResolvida || (Array.isArray(evento.area_ids) && evento.area_ids.includes(areaSaidaResolvida)))
          .map((evento) => ({
            ...evento,
            ponto_nome: pontosById[evento.ponto_suplementacao_id]?.nome_ponto || evento.ponto_nome || 'Cocho',
            ponto_id: evento.ponto_suplementacao_id,
          }));

        setEventosAbertos(abertos);

        if (abertos.length > 0 && !podeLancarSuplementacao) {
          // R4: sem "lançar suplementação" não há fechamento (o servidor recusa);
          // move sem tocar no consumo, que continua aberto — e diz isso.
          setConsumoAbertoSemPermissao(abertos.length);
          setEtapa('movimentacao');
        } else if (abertos.length > 0) {
          setMostrarPerguntaConsumo(true);
          setEtapa('confirmar_consumo');
          const sobrasIniciais = {};
          abertos.forEach((ev) => {
            sobrasIniciais[ev.id] = '0';
          });
          setFormData((prev) => ({ ...prev, sobras_cocho: sobrasIniciais }));
        } else {
          setEtapa('movimentacao');
        }
      } catch (error) {
        console.error('Erro ao verificar eventos:', error);
        setEtapa('movimentacao');
      }
    };

    verificarEventosAbertos();
  }, [areaSaidaResolvida, empresaSelecionadaId]);

  // Agrupar lotes por categoria
  const categoriasPorLote = lotesOriginais.reduce((acc, lote) => {
    const cat = lote.categoria?.toUpperCase() || 'SEM CATEGORIA';
    if (!acc[cat]) {
      acc[cat] = {
        categoria: cat,
        quantidade_total: 0,
        peso_medio: lote.peso_medio_kg || 0,
        lotes: []
      };
    }
    acc[cat].quantidade_total += lote.quantidade_cabecas || 0;
    acc[cat].lotes.push(lote);
    return acc;
  }, {});

  const categorias = Object.values(categoriasPorLote);




  const handleMovimentacaoChange = (index, field, value) => {
    setFormData((prev) => {
      const novasMovimentacoes = [...prev.movimentacoes];
      novasMovimentacoes[index] = {
        ...novasMovimentacoes[index],
        [field]: field === 'quantidade' || field === 'peso_medio' ? value === '' ? '' : parseFloat(value) || 0 : value
      };
      return { ...prev, movimentacoes: novasMovimentacoes };
    });
  };

  // D-PROD-432: só as categorias marcadas seguem; "Mover todos?" ligado = todas, com o total.
  const movimentacoesEfetivas = (dados) => dados.mover_todos === 'sim'
    ? dados.movimentacoes.map(({ selecionada, ...m }) => ({ ...m, quantidade: m.quantidade_maxima }))
    : dados.movimentacoes.filter((m) => m.selecionada !== false).map(({ selecionada, ...m }) => m);
  const totalDisponivel = formData.movimentacoes.reduce((s, m) => s + (Number(m.quantidade_maxima) || 0), 0);
  const totalMovendo = movimentacoesEfetivas(formData).reduce((s, m) => s + (Number(m.quantidade) || 0), 0);
  const totaisSolicitadosPorCategoria = movimentacoesEfetivas(formData).reduce((acc, item) => {
    const categoria = item.categoria;
    acc[categoria] = (acc[categoria] || 0) + (parseFloat(item.quantidade) || 0);
    return acc;
  }, {});



  const buscarSobrasDestinoPendentes = async () => {
    if (!formData.area_entrada_id) return [];

    const [todosPontos, todosEventos] = await Promise.all([
      listarTodosPontosSuplementacao(),
      listarEventosSuplementacao(),
    ]);

    const cochosDestino = todosPontos.filter((ponto) => {
      const areaIds = Array.isArray(ponto.area_vinculada_ids) ? ponto.area_vinculada_ids.filter(Boolean) : [];
      const vinculadoNaArea = areaIds.includes(formData.area_entrada_id) || ponto.area_vinculada_id === formData.area_entrada_id;
      return ponto.empresa_id === empresaSelecionadaId && ponto.status !== 'Inativo' && String(ponto.categoria_ponto || '').toUpperCase() === 'COCHO' && vinculadoNaArea;
    });

    return cochosDestino.map((ponto) => {
      const ultimoEvento = todosEventos
        .filter((evento) => evento.empresa_id === empresaSelecionadaId && evento.ponto_suplementacao_id === ponto.id)
        .sort((a, b) => new Date(b.data_lancamento) - new Date(a.data_lancamento))[0];

      const sobraKg = Number(ultimoEvento?.sobra_kg || 0);
      if (!ultimoEvento || sobraKg <= 0 || ultimoEvento.dias_periodo == null) return null;

      return {
        ponto_id: ponto.id,
        ponto_nome: ponto.nome_ponto,
        produto: ultimoEvento.produto,
        produto_id: ultimoEvento.produto_id || null,
        tipo_consumo: ultimoEvento.tipo_consumo || null,
        sobra_kg: sobraKg,
        ultimo_lancamento_data: ultimoEvento.data_lancamento,
      };
    }).filter(Boolean);
  };

  const executarMovimentacao = async (dados, sobrasAproveitar = []) => {
    console.log('Enviando movimentação:', { ...dados, sobras_destino_aproveitar: sobrasAproveitar });
    setLoading(true);
    try {
      await onSubmit({ ...dados, movimentacoes: movimentacoesEfetivas(dados), sobras_destino_aproveitar: sobrasAproveitar });
    } finally {
      setLoading(false);
    }
  };

  /**
   * D-PROD-137 (SUP-01): o passo do consumo só CALCULA o fechamento (sobra,
   * dias, rateio por lote) — nada é gravado aqui. O fechamento vai junto da
   * movimentação (`fechamentos_consumo`) e o DetalhesLote grava depois de o
   * servidor confirmar a transferência. Antes ele era gravado aqui, primeiro:
   * transferência recusada, "Cancelar" ou offline deixavam o período fechado
   * sem o gado ter saído, com a tela dizendo "Nada foi gravado".
   */
  const handleFecharEventos = async () => {
    if (loading) return;
    setLoading(true);
    try {
      setProgresso({ show: true, atual: 0, total: eventosAbertos.length, mensagem: 'Calculando o fechamento...' });

      const fechamentos = [];
      for (let i = 0; i < eventosAbertos.length; i++) {
        const evento = eventosAbertos[i];
        setProgresso({ show: true, atual: i + 1, total: eventosAbertos.length, mensagem: `Calculando consumo ${i + 1}/${eventosAbertos.length}...` });

        const sobra = parseFloat(formData.sobras_cocho[evento.id] || 0);
        const diasPeriodo = calcularDiasPeriodo(evento.data_lancamento, formData.data_movimentacao);
        const saldoFisicoMaximo = (evento.quantidade_total_kg || 0) + (evento.sobra_kg || 0);
        if (sobra < 0 || sobra > saldoFisicoMaximo) {
          throw new Error(`A sobra informada para ${evento.ponto_nome} está fora do limite físico do período.`);
        }

        const preparado = await prepararFechamentoPeriodo({
          evento,
          diasPeriodo,
          sobraInicial: evento.sobra_kg || 0,
          sobraFinal: sobra,
          // D-PROD-206: o campo é obrigatório nesta tela (começa em 0); vazio contaria como não medida.
          sobraInformada: String(formData.sobras_cocho[evento.id] ?? '').trim() !== '',
        });
        fechamentos.push({ ...preparado, ponto_nome: evento.ponto_nome, data_fechamento: formData.data_movimentacao });
      }

      setFormData((prev) => ({ ...prev, fechamentos_consumo: fechamentos }));
      setProgresso({ show: true, atual: eventosAbertos.length, total: eventosAbertos.length, mensagem: 'Fechamento calculado: será gravado com a movimentação.' });

      setTimeout(() => {
        setProgresso({ show: false, atual: 0, total: 0, mensagem: '' });
        setEtapa('movimentacao');
      }, 500);

    } catch (error) {
      console.error('Erro ao calcular o fechamento:', error);
      setProgresso({ show: false, atual: 0, total: 0, mensagem: '' });
      // D-PROD-429: sem internet o cálculo pode faltar (lê o rebanho do período no servidor); a mudança segue sem ele.
      const semInternet = typeof navigator !== 'undefined' && navigator.onLine === false;
      notifyError(
        'Erro',
        semInternet
          ? 'Sem internet, o fechamento do consumo não pôde ser calculado. Nada foi gravado. Para mover agora, volte e escolha "Não fechar"; feche o consumo depois, no cocho (Lançar).'
          : 'Não foi possível calcular o fechamento do consumo. Nada foi gravado.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;

    if (!formData.area_saida_id) {
      notifyWarning("Atenção", 'Selecione a área de saída');
      return;
    }

    if (!formData.area_entrada_id) {
      notifyWarning("Atenção", 'Selecione a área de entrada');
      return;
    }

    if (formData.mover_todos === 'nao') {
      if (movimentacoesEfetivas(formData).length === 0) {
        notifyWarning("Atenção", 'Marque pelo menos uma categoria');
        return;
      }

      const temQuantidadeInvalida = movimentacoesEfetivas(formData).some((m) => !m.quantidade || m.quantidade <= 0);
      if (temQuantidadeInvalida) {
        notifyWarning("Atenção", 'Todas as movimentações devem ter quantidade maior que zero');
        return;
      }

      const categoriasExcedidas = Object.entries(totaisSolicitadosPorCategoria).filter(([categoria, total]) => total > (categoriasPorLote[categoria]?.quantidade_total || 0));
      if (categoriasExcedidas.length > 0) {
        notifyWarning("Atenção", 'A soma movimentada por categoria excede o total disponível em um ou mais grupos.');
        return;
      }
    }

    // R2E-P1 (D-PROD-107): no ledger (posições) e sem conexão, não busca sobras
    // (a busca falharia em silêncio): segue para o envio. D-PROD-429: sem conexão
    // a transferência fica guardada no aparelho e sobe depois; as sobras do cocho
    // do destino (um lançamento novo) ficam para quando houver internet.
    const ehLedger = lotesOriginais.some((l) => l?.__posicao === true);
    if (ehLedger && typeof navigator !== 'undefined' && navigator.onLine === false) {
      await executarMovimentacao(formData, []);
      return;
    }

    // R4: aproveitar sobra no destino grava suplementação — só com "lançar".
    if (!sobraDestinoDecidida && podeLancarSuplementacao) {
      const pendentes = await buscarSobrasDestinoPendentes();
      if (pendentes.length > 0) {
        setSobrasDestinoPendentes(pendentes);
        setMovimentacaoAguardandoSobra({ ...formData });
        setMostrarPerguntaSobraDestino(true);
        return;
      }
      setSobraDestinoDecidida(true);
    }

    await executarMovimentacao(formData, []);
  };

  if (etapa === 'verificacao') {
    return (
      <div className="mk-ll" role="status">
          <div className="text-center py-8">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-slate-900 mx-auto"></div>
            <p className="text-xs text-slate-600 mt-4">Verificando eventos de suplementação abertos...</p>
          </div>
      </div>);

  }

  if (etapa === 'fechamento_consumo') {
    return (
      <>
      <LancLoteForm onSubmit={(e) => { e.preventDefault(); handleFecharEventos(); }}>
            {progresso.show &&
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-blue-900">{progresso.mensagem}</span>
                  <span className="text-xs text-blue-700">{progresso.atual}/{progresso.total}</span>
                </div>
                <div className="w-full bg-blue-200 rounded-full h-2">
                  <div
                  className="bg-blue-600 h-2 rounded-full transition-all duration-300"
                  style={{ width: `${progresso.atual / progresso.total * 100}%` }}>
                </div>
                </div>
              </div>
            }
            <LancLoteAviso tom="ambar">
              <p className="mb-1 font-semibold">Fechamento de consumo necessário</p>
              <p className="mb-1">
                <strong>Atenção:</strong> Existem {eventosAbertos.length} evento(s) de suplementação em aberto na área de origem.
              </p>
              <p className="text-xs text-amber-800">
                Para mover o gado, é necessário fechar esses períodos informando a data do fechamento e quanto sobrou no cocho.
              </p>
            </LancLoteAviso>

            <FL label="Data do fechamento do consumo" required>
              <Input
                type="date"
                value={formData.data_movimentacao}
                onChange={(e) => setFormData({ ...formData, data_movimentacao: e.target.value })}
                className={LL_CTL}
                required
              />
            </FL>

            <LancLoteItens>
              {eventosAbertos.map((evento) => {
                const diasPeriodo = calcularDiasPeriodo(evento.data_lancamento, formData.data_movimentacao);
                return (
                  <LancLoteItem key={evento.id} titulo={evento.ponto_nome} sub={<div className="text-[10px] text-slate-600 mt-1 space-y-0.5">
                        <div>Lançamento: {new Date(evento.data_lancamento).toLocaleDateString()}</div>
                        <div>Produto: {evento.produto}</div>
                        <div>Quantidade fornecida: {evento.quantidade_total_kg.toFixed(1)} kg</div>
                        <div className="font-semibold text-blue-700">Período: {diasPeriodo} dia(s)</div>
                      </div>}>

                    <>
                      <FL label="Sobra no cocho (kg)" required>
                        <Input
                          type="number"
                          step="0.1"
                          min="0"
                          max={(evento.quantidade_total_kg || 0) + (evento.sobra_kg || 0)}
                          value={formData.sobras_cocho[evento.id] || ''}
                          onChange={(e) => setFormData({
                            ...formData,
                            sobras_cocho: {
                              ...formData.sobras_cocho,
                              [evento.id]: e.target.value
                            }
                          })}
                          className={LL_CTL}
                          placeholder="0.0"
                          required />
                      </FL>
                      <p className="text-[10px] text-slate-500">
                        Informe 0 se não sobrou nada no cocho
                      </p>
                    </>

                    <div className="mk-ll__cheio mk-ll__item-rodape">
                      <strong>Consumo calculado:</strong>{' '}
                      {(evento.quantidade_total_kg - parseFloat(formData.sobras_cocho[evento.id] || 0) + parseFloat(evento.sobra_kg || 0)).toFixed(1)} kg
                    </div>
                  </LancLoteItem>);

              })}
            </LancLoteItens>

            <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={loading || progresso.show} textoAcao="Fechar Consumos e Continuar" textoEnviando="Fechando..." enviando={loading || progresso.show} />
      </LancLoteForm>

        <Dialog open={progresso.show} onOpenChange={() => {}}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-sm">Processando...</DialogTitle>
            </DialogHeader>
            <div className="space-y-2">
              <p className="text-xs text-slate-600">{progresso.mensagem}</p>
              <Progress value={progresso.atual / progresso.total * 100} className="w-full h-1.5" />
            </div>
          </DialogContent>
        </Dialog>
      </>);

  }

  return (
    <>
    <LancLoteForm onSubmit={handleSubmit}>
          {consumoAbertoSemPermissao > 0 &&
          <LancLoteAviso tom="ambar">
              <p className="mb-1 font-semibold" data-testid="consumo-aberto-sem-permissao">Consumo do cocho continua aberto</p>
              <p className="text-xs text-amber-800">
                Há {consumoAbertoSemPermissao} consumo(s) de suplementação em aberto na área de origem. Seu perfil não fecha consumo nem
                aproveita sobra de cocho (permissão "Lançar suplementação"): o gado será movido e o consumo seguirá aberto até alguém
                com essa permissão fechá-lo.
              </p>
            </LancLoteAviso>
          }
          {fechamentosPendentes.length > 0 &&
          <LancLoteAviso tom="ambar">
              <p className="mb-1 font-semibold" data-testid="fechamento-com-movimentacao">Fechamento do consumo junto com a movimentação</p>
              <p className="text-xs text-amber-800">
                O consumo de {fechamentosPendentes.map((f) => f.ponto_nome).join(', ')} será fechado em{' '}
                {String(fechamentosPendentes[0].data_fechamento || '').split('-').reverse().join('/')} quando a movimentação for
                gravada. Se ela não for gravada (recusa, cancelamento ou sem conexão), o consumo continua aberto.
              </p>
            </LancLoteAviso>
          }
          {/* D-PROD-432: cards brancos — Trajeto (saindo → entrando), data + "Mover todos?", Categorias. */}
          <section className="mk-mv__card" data-testid="mov-rota">
            <div className="mk-mv__card-tit">Trajeto</div>
            <div className="mk-mv__rota">
            <div className="mk-mv__trilho" aria-hidden>
              <span className="mk-mv__ponto" />
              <span className="mk-mv__linha" />
              <ArrowDown size={12} className="mk-mv__seta" />
              <span className="mk-mv__linha" />
              <span className="mk-mv__ponto mk-mv__ponto--destino" />
            </div>
            <div className="mk-mv__locais">
              {origemFixa ?
              <div data-testid="mov-saida-fixa" className="mk-mv__campo mk-mv__campo--travado" aria-readonly="true">
                  <span className="mk-mv__rotulo"><Lock size={12} aria-label="bloqueado" />Saindo de</span>
                  <span className="mk-mv__valor">
                    {setorSaidaInfo?.nome ? `${setorSaidaInfo.nome} · ` : ""}
                    <b>{areaSaidaInfo ? (areaSaidaInfo.numero_area ? `${areaSaidaInfo.numero_area} - ${areaSaidaInfo.nome}` : areaSaidaInfo.nome) : "pasto atual do lote"}</b>
                  </span>
                </div> :
              <>
              <FL label="Setor de saída" required>
                <B1Select value={formData.setor_saida_id || ''} onChange={(e) => { const v = e.target.value; setFormData({ ...formData, setor_saida_id: v === '__none__' ? '' : v, area_saida_id: '' }); }} className={LL_CTL}>
                    {setores.map((setor) =>
                    <option key={setor.id} value={setor.id}>{setor.nome}</option>
                    )}
                </B1Select>
              </FL>
              <FL label="Área e módulo de saída" required>
                <B1Select value={formData.area_saida_id || ''} onChange={(e) => { const v = e.target.value; setFormData({ ...formData, area_saida_id: v === '__none__' ? '' : v }); }} disabled={!formData.setor_saida_id} className={LL_CTL}>
                    {areasSaida.map((area) =>
                    <option key={area.id} value={area.id}>
                        {area.numero_area ? `${area.numero_area} - ${area.nome}` : area.nome}
                      </option>
                    )}
                </B1Select>
              </FL>
              </>
              }
              <EscolhaPasto
                setores={setores}
                areas={areasDestino}
                setorInicial={formData.setor_entrada_id || setorSaidaInfo?.id || ''}
                value={formData.area_entrada_id || ''}
                onChange={(area) => setFormData((prev) => ({ ...prev, area_entrada_id: area.id, setor_entrada_id: area.setor_id || '' }))} />
            </div>
            </div>
          </section>

          <section className="mk-mv__card mk-mv__card--linha">
            <div className="mk-mv__data">
              <FL label="Data da Movimentação" required>
                {/* Com fechamento calculado, a data é a do fechamento (dias do período): fica fixa. */}
                {fechamentosPendentes.length > 0 ?
                <input type="date" value={formData.data_movimentacao} readOnly disabled className={`flex w-full rounded-md px-3 py-1 disabled:cursor-not-allowed disabled:opacity-50 ${LL_CTL}`} /> :
                <Input type="date" value={formData.data_movimentacao} onChange={(e) => setFormData({ ...formData, data_movimentacao: e.target.value })} className={LL_CTL} required />
                }
              </FL>
              <Calendar size={18} className="mk-mv__data-ic" aria-hidden />
            </div>
            <label className="mk-mv__todos">
              <span>Mover todos? <span className="req">*</span></span>
              <ToggleSwitch ariaLabel="Mover todos?" checked={formData.mover_todos === "sim"} onChange={(checked) => setFormData({ ...formData, mover_todos: checked ? "sim" : "nao" })} />
            </label>
          </section>

          <section className="mk-mv__card mk-mv__cats" data-testid="mov-categorias">
            <div className="mk-mv__card-tit">Categorias</div>
            {formData.movimentacoes.map((mov, index) => {
              const todos = formData.mover_todos === 'sim';
              const marcada = mov.selecionada !== false;
              return (
                <div key={mov.categoria} className={`mk-mv__cat${!todos && !marcada ? ' mk-mv__cat--fora' : ''}`} data-testid="mov-categoria">
                  {!todos &&
                  <input type="checkbox" className="mk-mv__check" aria-label={`Mover ${mov.categoria}`} checked={marcada} onChange={(e) => handleMovimentacaoChange(index, 'selecionada', e.target.checked)} />
                  }
                  <span className="mk-mv__cat-txt">
                    <span className="mk-mv__cat-nome">{mov.categoria}</span>
                    {!todos && !marcada && <span className="mk-mv__cat-sub">{mov.quantidade_maxima} cab</span>}
                  </span>
                  {todos && <span className="mk-mv__cat-total">{mov.quantidade_maxima} cab</span>}
                  {!todos && marcada &&
                  <span className="mk-mv__qtd">
                      <input type="number" inputMode="numeric" min="1" max={mov.quantidade_maxima} aria-label={`Quantidade de ${mov.categoria}`} className="mk-mv__qtd-ed" value={mov.quantidade}
                        onChange={(e) => { const v = e.target.value; if (v === '' || parseFloat(v) <= mov.quantidade_maxima) handleMovimentacaoChange(index, 'quantidade', v); }} />
                      <span className="mk-mv__de">de</span>
                      <span className="mk-mv__qtd-max" aria-readonly="true" aria-label={`total ${mov.quantidade_maxima}`}><Lock size={12} aria-hidden />{mov.quantidade_maxima}</span>
                    </span>
                  }
                </div>);
            })}
            <div className="mk-mv__resumo" data-testid="mov-resumo"><span>Movendo</span><strong>{totalMovendo} de {totalDisponivel} cab</strong></div>
          </section>

          <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={loading} textoAcao="Confirmar Movimentação" textoEnviando="Movimentando..." enviando={loading} />
    </LancLoteForm>

      <Dialog open={progresso.show} onOpenChange={() => {}}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm">Processando...</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-xs text-slate-600">{progresso.mensagem}</p>
            <Progress value={progresso.atual / progresso.total * 100} className="w-full h-1.5" />
          </div>
        </DialogContent>
      </Dialog>

    <AlertDialog open={mostrarPerguntaConsumo} onOpenChange={setMostrarPerguntaConsumo}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-sm">Existe consumo em aberto</AlertDialogTitle>
          <AlertDialogDescription className="text-xs">
            Este lote está com {eventosAbertos.length} consumo(s) em aberto. Deseja fechar o consumo antes de mover?
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            className="h-8 text-xs"
            onClick={() => {
              setMostrarPerguntaConsumo(false);
              setEtapa('movimentacao');
            }}
          >
            Não fechar
          </AlertDialogCancel>
          <AlertDialogAction
            className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700"
            onClick={() => {
              setMostrarPerguntaConsumo(false);
              setEtapa('fechamento_consumo');
            }}
          >
            Fechar consumo
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog open={mostrarPerguntaSobraDestino} onOpenChange={setMostrarPerguntaSobraDestino}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-sm">Aproveitar sobra no cocho de destino?</AlertDialogTitle>
          <AlertDialogDescription className="text-xs space-y-2">
            <span className="block">A área de entrada possui cocho(s) com sobra de ciclo fechado. Deseja abrir novo registro em aberto aproveitando esse saldo após salvar a movimentação?</span>
            <span className="block rounded-md border border-amber-200 bg-amber-50 p-2 text-amber-900">
              {sobrasDestinoPendentes.map((item) => `${item.ponto_nome}: ${item.sobra_kg.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`).join(' • ')}
            </span>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel
            className="h-8 text-xs"
            onClick={() => {
              setSobraDestinoDecidida(true);
              setMostrarPerguntaSobraDestino(false);
              executarMovimentacao(movimentacaoAguardandoSobra || formData, []);
            }}
          >
            Não aproveitar
          </AlertDialogCancel>
          <AlertDialogAction
            className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700"
            onClick={() => {
              setSobraDestinoDecidida(true);
              setMostrarPerguntaSobraDestino(false);
              executarMovimentacao(movimentacaoAguardandoSobra || formData, sobrasDestinoPendentes);
            }}
          >
            Aproveitar saldo
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>);

}

const nomeArea = (area) => (area?.numero_area ? `${area.numero_area} - ${area.nome}` : area?.nome || "");

/**
 * D-PROD-432: "Entrando em" — escolhe o setor (um só, em botões) e o pasto do setor, com pesquisa.
 * A lista mostra só o nome do pasto: o setor já está escolhido em cima.
 */
function EscolhaPasto({ setores, areas, setorInicial, value, onChange }) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const atual = areas.find((a) => a.id === value) || null;
  const setoresComPasto = setores.filter((s) => areas.some((a) => a.setor_id === s.id));
  const [setorId, setSetorId] = useState("");
  const setorAtual = setores.find((s) => s.id === atual?.setor_id) || null;
  const abrir = () => {
    const inicial = atual?.setor_id || setorInicial;
    setSetorId(setoresComPasto.some((s) => s.id === inicial) ? inicial : setoresComPasto[0]?.id || "");
    setBusca("");
    setAberto(true);
  };
  const termo = busca.trim().toLowerCase();
  const lista = areas
    .filter((a) => a.setor_id === setorId)
    .filter((a) => !termo || nomeArea(a).toLowerCase().includes(termo));
  return (
    <>
      <button type="button" className="mk-mv__campo mk-mv__escolha" aria-haspopup="dialog" aria-label="Entrando em" onClick={abrir}>
        <span className="mk-mv__rotulo">Entrando em <span className="req">*</span></span>
        <span className="mk-mv__valor mk-mv__valor--ativo">
          {atual ? <>{setorAtual?.nome ? `${setorAtual.nome} · ` : ""}<b>{nomeArea(atual)}</b></> : <span className="mk-mv__vazio">Escolha o pasto</span>}
        </span>
        <ChevronDown size={18} className="mk-mv__chev" aria-hidden />
      </button>
      {aberto ?
      <MobileSheet open onClose={() => setAberto(false)} label="Entrando em" title="Entrando em" initialLarge>
          <div className="mk-mv__filtros">
          <div className="mk-mv__busca">
            <Search size={20} aria-hidden />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Pesquisar pasto…" aria-label="Pesquisar pasto" />
            {busca ? <button type="button" aria-label="Limpar pesquisa" onClick={() => setBusca("")}><X size={18} /></button> : null}
          </div>
          <div className="mk-mv__setor-tit">Setor</div>
          <div className="mk-mv__setores" role="radiogroup" aria-label="Setor">
            {setoresComPasto.map((s) =>
            <button key={s.id} type="button" role="radio" aria-checked={s.id === setorId} className={`mk-mv__setor${s.id === setorId ? " is-on" : ""}`} onClick={() => setSetorId(s.id)}>{s.nome}</button>
            )}
          </div>
          </div>
          <div className="mk-mv__pastos" role="listbox" aria-label="Pastos">
            {!lista.length ? <div className="mk-mv__pastos-vazio">Nenhum pasto</div> : null}
            {lista.map((a) =>
            <button key={a.id} type="button" role="option" aria-selected={a.id === value} className={`mk-mv__pasto${a.id === value ? " is-on" : ""}`} onClick={() => { onChange(a); setAberto(false); }}>
                <span className="mk-mv__radio" aria-hidden />
                <span className="mk-mv__pasto-nome">{nomeArea(a)}</span>
              </button>
            )}
          </div>
        </MobileSheet> :
      null}
    </>);
}
