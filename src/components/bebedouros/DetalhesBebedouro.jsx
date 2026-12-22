import React, { useCallback, useId, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Droplet, History, Plus } from "lucide-react";
import { listarIconesPorTipoEntidade, listarPontosDaEmpresa } from "@/services/mapaService";
import { gruposAtendidosPeloBebedouro, listarGruposComCabecas } from "@/services/bebedouroRebanhoService";
import { useBebedouroHistorico } from "@/hooks/useBebedouroHistorico";
import { LancLoteDialogo } from "@/components/lotes/LancamentoLoteUi";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import LinhaDoTempo from "@/components/mapa/detalhes-lote/LinhaDoTempo";
import { Aviso, Cartao, Celula, Chip, Grade, Linha, RodapePilulas, TituloBloco, Vazio } from "@/components/mapa/detalhes-lote/blocos";
import { VAZIO } from "@/components/mapa/detalhes-lote/historicoDoPasto";
import BebedouroTimeline from "./BebedouroTimeline";
import { diasDoHistorico, fmtMoeda, temTexto, textoOuVazio } from "./cartoesDoBebedouro";
import FormularioLancamentoBebedouro from "./FormularioLancamentoBebedouro";
import { ordenarHistoricoBebedouroPorData, resumoHistoricoBebedouro } from "./historicoBebedouroPorData";
import "@/styles/mk-dp-bebedouro.css";
import { useEmpresaAtiva } from "@/hooks/useEmpresaAtiva";
import { dataNaTela, numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

/*
 * Detalhe do bebedouro no desenho do Detalhes do Lote v12 (D-PROD-220, tela
 * `telaBebedouro` do v12), dentro da `CascaDetalhe` — título = nome, sub
 * "Bebedouro"; no diálogo do Mapa Geral eles vão para o cabeçalho do diálogo:
 *
 *   cartão (ícone, nome, tipo · capacidade, status) → aviso de ponto sem
 *   cadastro → Resumo operacional → Último registro → Informações do
 *   bebedouro → Histórico do bebedouro (os últimos lançamentos)
 *   rodapé: Lançar · Histórico
 *
 * Só a apresentação mudou: consultas, permissões (D-PROD-137), cálculo das
 * próximas datas pela data do lançamento (`resumoHistoricoBebedouro`) e o ponto
 * de referência são os de antes.
 *
 * D-PROD-222: "Lançar" e "Histórico" abrem como os manejos do lote, num
 * `LancLoteDialogo` POR CIMA do detalhe (popup no desktop, tela cheia no
 * celular), com o bebedouro no subtítulo — o detalhe fica por baixo, sem telas
 * empilhadas:
 *   - Lançar: "Lançamento no Bebedouro", o MESMO formulário no desenho do manejo
 *     (`FormularioLancamentoBebedouro`); o ✕ fecha, o ✓ envia;
 *   - Histórico (e o "Ver tudo" do resumo): largo e só de leitura, o histórico
 *     completo nos cartões do manejo (`BebedouroTimeline`), com o "Excluir" do
 *     último lançado no sistema.
 * Na tela Bebedouros (fora do mapa) é igual: os diálogos abrem por cima da página.
 *
 * Histórico carregando ou com erro (sem cópia): o detalhe diz isso, em vez de
 * "Nenhum lançamento ainda." e custo R$ 0,00; o diálogo do Histórico também.
 *
 * Ícone do cartão: o subícone configurado do bebedouro (o mesmo do mapa,
 * mostrado aqui antes do v12); sem ícone configurado, a gota do v12.
 */

const LIMITE_DO_RESUMO = 5;
/** @type {any[]} */
const SEM_HISTORICO = [];

const formatDateBR = (value) => value ? dataNaTela(new Date(`${String(value).split("T")[0]}T00:00:00`)) : "";
const addDaysToDate = (value, days) => {
  if (!value || !days) return VAZIO;
  const date = new Date(`${String(value).split("T")[0]}T00:00:00`);
  date.setDate(date.getDate() + Number(days));
  return dataNaTela(date);
};
const getPeriodDays = (periodicidade, personalizado) => {
  if (periodicidade === "Personalizado") return Number(personalizado || 0);
  if (periodicidade === "Semanal") return 7;
  if (periodicidade === "Quinzenal") return 15;
  if (periodicidade === "Mensal") return 30;
  return 0;
};
const normalizeText = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();

/** Status do cadastro (BEBEDOURO_STATUS) → tom do chip: Ativo em dia, manutenção em atenção, o resto neutro. */
const TOM_DO_STATUS = /** @type {Record<string, "ok" | "atencao">} */ ({ Ativo: "ok", "Em manutenção": "atencao" });

/**
 * D-PROD-137 (BEB-01/BEB-03/BEB-04): "Lançar" e "Excluir" seguem a regra do
 * servidor, calculada por quem monta o componente (`src/lib/bebedouroPermissions.js`)
 * — padrão `false`, o lado seguro: quem esquecer de passar não oferece ação
 * que o servidor recusaria. Esses botões ficam fora da heurística de texto do
 * Layout (`data-permissao-explicita`), que não sabe que o servidor aceita
 * "novo" OU "salvar". Ponto BEBEDOURO sem cadastro não lança: o histórico
 * ficaria órfão (sem `bebedouro_id`), e o servidor recusa.
 *
 * Na tela Bebedouros a página já tem o próprio cabeçalho: ela passa
 * `semCabecalho`, e a casca fica sem o cabeçalho próprio. Não há barra do
 * registro — o resumo nunca sai da tela, e os diálogos de Lançar e Histórico
 * fecham pelo próprio ✕ —, e `onSubFlowChange(true)` trava a navegação entre
 * registros enquanto um deles está aberto.
 *
 * @param {object} props
 * @param {object} props.bebedouro
 * @param {boolean} [props.podeLancar] a permissão efetiva cobre o POST do histórico
 * @param {boolean} [props.podeExcluir] a permissão efetiva cobre o DELETE do histórico
 * @param {(locked: boolean) => void} [props.onSubFlowChange] true enquanto o lançamento ou o histórico está aberto por cima
 * @param {boolean} [props.semCabecalho] fora do diálogo, sem o cabeçalho da casca (a tela Bebedouros, que tem o próprio)
 */
export default function DetalhesBebedouro({
  bebedouro,
  podeLancar = false,
  podeExcluir = false,
  onSubFlowChange,
  semCabecalho = false,
}) {
  const empresaId = useEmpresaAtiva();
  // Diálogo aberto por cima do detalhe (D-PROD-222): o lançamento ou o histórico completo.
  const [aberto, setAberto] = useState(/** @type {null | "lancamento" | "historico"} */ (null));
  const registroReal = Boolean(bebedouro?.id && !String(bebedouro.id).startsWith("ponto-"));
  const lancamentoDisponivel = podeLancar === true && registroReal;
  const idBase = useId();
  const ids = { resumo: `${idBase}-resumo`, ultimo: `${idBase}-ultimo`, info: `${idBase}-info`, historico: `${idBase}-historico` };

  const abrir = useCallback((/** @type {"lancamento" | "historico"} */ qual) => setAberto(qual), []);
  const fechar = useCallback(() => setAberto(null), []);

  React.useEffect(() => {
    onSubFlowChange?.(aberto !== null);
  }, [aberto, onSubFlowChange]);

  React.useEffect(() => {
    setAberto(null);
  }, [bebedouro?.id]);

  // Permissão revogada (revalidada no foco/minuto) com o formulário aberto: o diálogo fecha.
  React.useEffect(() => {
    if (aberto === "lancamento" && !lancamentoDisponivel) setAberto(null);
  }, [aberto, lancamentoDisponivel]);

  const { data: iconesConfig = [] } = useQuery({
    queryKey: ["configuracao-icones-bebedouro-detalhe", empresaId],
    queryFn: async () => {
      const icones = await listarIconesPorTipoEntidade("Ponto");
      return icones.filter((item) => item.ativo !== false);
    },
    enabled: !!empresaId,
    staleTime: 10 * 60 * 1000
  });
  // Etapa 5 (D-PROD-412): os grupos do pasto (pasto × categoria), da mesma fonte do mapa — não o cadastro de entrada.
  const { data: grupos = [] } = useQuery({
    queryKey: ["grupos-bebedouro-detalhe", empresaId],
    queryFn: () => listarGruposComCabecas(empresaId),
    enabled: !!empresaId,
    staleTime: 60 * 1000
  });
  const { data: pontosReferencia = [] } = useQuery({
    queryKey: ["pontos-referencia-bebedouro-detalhe", empresaId],
    queryFn: async () => {
      const pontos = await listarPontosDaEmpresa(empresaId);
      return pontos.filter((ponto) => ponto.ativo !== false);
    },
    enabled: !!empresaId,
    staleTime: 60 * 1000
  });
  const consultaHistorico = useBebedouroHistorico(empresaId, registroReal ? bebedouro?.id : null);
  const historico = Array.isArray(consultaHistorico.data) ? consultaHistorico.data : SEM_HISTORICO;
  // O hook preenche `[]` enquanto busca (placeholder): isso não é "nenhum lançamento".
  const carregandoHistorico = registroReal && Boolean(consultaHistorico.isPlaceholderData);
  const erroHistorico = registroReal && Boolean(consultaHistorico.isError) && historico.length === 0;
  const historicoIndisponivel = carregandoHistorico || erroHistorico;
  // Resumo pela data do lançamento, não pela ordem de criação (lançamento retroativo).
  const { ultimoLancamento, ultimaLimpeza: ultimoLancamentoLimpeza, ultimaInspecao } = useMemo(() => resumoHistoricoBebedouro(historico), [historico]);
  // A linha do tempo do resumo usa a mesma ordem; a completa (Histórico) fica na do servidor (o "Excluir" vale para o mais recente por criação).
  const historicoPorData = useMemo(() => ordenarHistoricoBebedouroPorData(historico), [historico]);
  const diasDoResumo = useMemo(() => diasDoHistorico(historicoPorData.slice(0, LIMITE_DO_RESUMO)), [historicoPorData]);
  const custoTotal = historico.reduce((sum, item) => sum + Number(item.custo || 0), 0);
  const iconePonto = useMemo(() => {
    const tipoBebedouro = normalizeText(bebedouro?.tipo || "");
    const nomeBebedouro = normalizeText(bebedouro?.nome || "");
    return iconesConfig.find((item) => {
      const categoriaIcone = normalizeText(item.categoria || "");
      if (categoriaIcone === "BEBEDOURO") return true;
      if (categoriaIcone && tipoBebedouro.includes(categoriaIcone)) return true;
      if (categoriaIcone && nomeBebedouro.includes(categoriaIcone)) return true;
      return false;
    });
  }, [iconesConfig, bebedouro?.tipo, bebedouro?.nome]);
  const subIconePonto = bebedouro?.sub_icone_url || bebedouro?.icone_url || iconePonto?.sub_icone_url || iconePonto?.icone_url || "";
  const pontoReferencia = pontosReferencia.find((ponto) => {
    const codigo = normalizeText(bebedouro?.codigo_interno);
    const nome = normalizeText(bebedouro?.nome);
    return ponto.id === bebedouro?.ponto_referencia_id ||
      (nome && normalizeText(ponto.nome) === nome) ||
      (codigo && normalizeText(ponto.sigla) === codigo) ||
      (codigo && normalizeText(ponto.numero_ponto) === codigo);
  });
  const numeroBebedouro = pontoReferencia?.numero_ponto || bebedouro?.numero_ponto || bebedouro?.codigo_interno || "";
  const areaIdsBebedouro = Array.isArray(bebedouro.area_vinculada_ids) && bebedouro.area_vinculada_ids.length ? bebedouro.area_vinculada_ids : bebedouro.pasto_id ? [bebedouro.pasto_id] : [];
  const nomesPastos = Array.isArray(bebedouro.area_vinculada_nomes) && bebedouro.area_vinculada_nomes.length ? bebedouro.area_vinculada_nomes : bebedouro.pasto_nome ? [bebedouro.pasto_nome] : [];
  const { cabecas: totalAnimaisAgua } = gruposAtendidosPeloBebedouro(grupos, areaIdsBebedouro);
  const diasLimpeza = getPeriodDays(bebedouro.periodicidade_limpeza, bebedouro.dias_limpeza_personalizado);
  const diasInspecao = getPeriodDays(bebedouro.periodicidade_inspecao, bebedouro.dias_inspecao_personalizado);
  const proximaLimpeza = addDaysToDate(ultimoLancamentoLimpeza?.data_lancamento, diasLimpeza);
  const proximaInspecao = addDaysToDate(ultimaInspecao?.data_lancamento || ultimaInspecao?.data_avaliacao, diasInspecao);

  const nome = String(bebedouro?.nome ?? "").trim();
  const capacidade = bebedouro.capacidade_litros ? `${numeroNaTela(Number(bebedouro.capacidade_litros))} L` : "";
  const status = temTexto(bebedouro.status) ? String(bebedouro.status) : "";
  const rotinaLimpeza = bebedouro.dias_limpeza_personalizado ? t("livestock.diaS", "{{dias}} dia(s)", { dias: bebedouro.dias_limpeza_personalizado }) : mostrarGravado(bebedouro.periodicidade_limpeza);
  const rotinaInspecao = bebedouro.dias_inspecao_personalizado ? t("livestock.diaS", "{{dias}} dia(s)", { dias: bebedouro.dias_inspecao_personalizado }) : mostrarGravado(bebedouro.periodicidade_inspecao);

  // Formulário aberto e a permissão (ou o cadastro) sumiu: o diálogo já fecha neste desenho; o efeito acima acerta o estado.
  const lancamentoAberto = aberto === "lancamento" && lancamentoDisponivel;
  const historicoAberto = aberto === "historico";
  // O bebedouro no subtítulo dos diálogos, como os lotes nos manejos do lote.
  const doBebedouro = [{ nome }];

  /** @type {Array<{ chave: string, rotulo: string, icone: import("lucide-react").LucideIcon, onClick: () => void, title: string }>} */
  const pilulas = [];
  if (lancamentoDisponivel) {
    pilulas.push({ chave: "lancar", rotulo: t("livestock.lancar", "Lançar"), icone: Plus, onClick: () => abrir("lancamento"), title: nome ? t("livestock.lancamentoNoBebedouro3", "Lançamento no bebedouro: {{nome}}", { nome }) : t("livestock.lancamentoNoBebedouro2", "Lançamento no bebedouro") });
  }
  pilulas.push({ chave: "historico", rotulo: t("common.historico", "Histórico"), icone: History, onClick: () => abrir("historico"), title: nome ? t("livestock.historicoDoBebedouro3", "Histórico do bebedouro: {{nome}}", { nome }) : t("livestock.historicoDoBebedouro2", "Histórico do bebedouro") });

  const ultimoValor = ultimoLancamento
    ? [formatDateBR(ultimoLancamento.data_lancamento), ultimoLancamento.hora_lancamento, ultimoLancamento.responsavel].filter(temTexto).join(" · ")
    : "";

  return (
    <>
      <CascaDetalhe
        titulo={nome || t("livestock.bebedouro", "Bebedouro")}
        sub={nome ? t("livestock.bebedouro", "Bebedouro") : ""}
        semCabecalho={semCabecalho}
        className="mk-dp-bebedouro"
        rodape={
          <div className="mk-dp-bebedouro__rodape" data-permissao-explicita="">
            <RodapePilulas itens={pilulas} rotulo={t("livestock.acoesDoBebedouro", "Ações do bebedouro")} />
          </div>
        }
      >
        <Cartao
          icone={subIconePonto ? undefined : Droplet}
          imagem={subIconePonto || undefined}
          titulo={nome || t("livestock.bebedouro", "Bebedouro")}
          sub={[mostrarGravado(bebedouro.tipo), capacidade].filter(temTexto).join(" · ") || undefined}
          chip={status ? <Chip tom={TOM_DO_STATUS[status] || "neutro"}>{mostrarGravado(status)}</Chip> : null}
        />
        {!registroReal ? <Aviso role="note">{t("livestock.pontoSemCadastroDeBebedouroCadastreO", "Ponto sem cadastro de bebedouro: cadastre-o no Mapa Cadastro para registrar lançamentos.")}</Aviso> : null}

        <TituloBloco id={ids.resumo}>{t("livestock.resumoOperacional", "Resumo operacional")}</TituloBloco>
        <Cartao role="group" aria-labelledby={ids.resumo}>
          <Grade>
            <Celula rotulo={t("livestock.animaisConsumindoAgua", "Animais consumindo água")} valor={totalAnimaisAgua ? t("livestock.cabecasCurto", "{{n}} cab", { n: numeroNaTela(totalAnimaisAgua) }) : VAZIO} />
            <Celula rotulo={t("livestock.proximaLimpeza", "Próxima limpeza")} valor={proximaLimpeza} />
            <Celula rotulo={t("livestock.proximaInspecao", "Próxima inspeção")} valor={proximaInspecao} />
            <Celula rotulo={t("livestock.custoAcumulado", "Custo acumulado")} valor={historicoIndisponivel ? VAZIO : fmtMoeda(custoTotal)} />
          </Grade>
        </Cartao>

        <TituloBloco id={ids.ultimo}>{t("common.ultimoRegistro", "Último registro")}</TituloBloco>
        <Cartao role="group" aria-labelledby={ids.ultimo}>
          {ultimoLancamento ? (
            <Linha
              rotulo={mostrarGravado(ultimoLancamento.tipo_lancamento, "bebedouro") || t("livestock.lancamento", "Lançamento")}
              sub={temTexto(ultimoLancamento.descricao) ? ultimoLancamento.descricao : undefined}
              valor={ultimoValor}
            />
          ) : (
            <Linha
              rotulo={carregandoHistorico ? t("common.carregando2", "Carregando...") : erroHistorico ? t("livestock.naoFoiPossivelCarregarOHistorico", "Não foi possível carregar o histórico.") : t("livestock.nenhumLancamentoAinda", "Nenhum lançamento ainda.")}
              className="mk-dp-bebedouro__fraco"
            />
          )}
        </Cartao>

        <TituloBloco id={ids.info}>{t("livestock.informacoesDoBebedouro", "Informações do bebedouro")}</TituloBloco>
        <Cartao role="group" aria-labelledby={ids.info}>
          <Grade>
            <Celula rotulo={t("livestock.numero", "Número")} valor={textoOuVazio(numeroBebedouro)} />
            <Celula rotulo={t("livestock.tipo", "Tipo")} valor={textoOuVazio(mostrarGravado(bebedouro.tipo))} />
            <Celula rotulo={t("livestock.status", "Status")} valor={textoOuVazio(mostrarGravado(status))} />
            <Celula rotulo={t("livestock.capacidade", "Capacidade")} valor={textoOuVazio(capacidade)} />
            <Celula rotulo={t("livestock.origemDaAgua", "Origem da água")} valor={textoOuVazio(mostrarGravado(bebedouro.origem_agua))} />
            <Celula rotulo={t("livestock.pastosAtendidos", "Pastos atendidos")} valor={textoOuVazio(nomesPastos.join(", "))} />
            <Celula rotulo={t("livestock.rotinaLimpeza", "Rotina limpeza")} valor={textoOuVazio(rotinaLimpeza)} />
            <Celula rotulo={t("livestock.rotinaInspecao", "Rotina inspeção")} valor={textoOuVazio(rotinaInspecao)} />
          </Grade>
          <Linha rotulo={t("common.observacoes", "Observações")} valor={textoOuVazio(bebedouro.observacoes)} quebra />
        </Cartao>

        <TituloBloco
          id={ids.historico}
          link={historico.length > LIMITE_DO_RESUMO ? t("livestock.verTudo", "Ver tudo") : undefined}
          onLink={() => abrir("historico")}
        >
          {t("livestock.historicoDoBebedouro2", "Histórico do bebedouro")}
        </TituloBloco>
        {carregandoHistorico ? (
          <div role="status" className="mk-dp-hist__estado">
            {t("livestock.carregandoHistorico", "Carregando histórico...")}
          </div>
        ) : erroHistorico ? (
          <div role="alert" className="mk-dp-hist__estado">
            {t("livestock.naoFoiPossivelCarregarOHistorico", "Não foi possível carregar o histórico.")}
          </div>
        ) : diasDoResumo.length ? (
          <LinhaDoTempo dias={diasDoResumo} rotulo={t("livestock.registrosDoBebedouro", "Registros do bebedouro")} />
        ) : (
          <Vazio icone={History}>{t("livestock.nenhumRegistro", "Nenhum registro.")}</Vazio>
        )}
      </CascaDetalhe>

      <LancLoteDialogo open={lancamentoAberto} onOpenChange={(v) => { if (!v) fechar(); }} titulo={t("livestock.lancamentoNoBebedouro", "Lançamento no Bebedouro")} lotes={doBebedouro}>
        {lancamentoAberto ? <FormularioLancamentoBebedouro bebedouro={bebedouro} onCancel={fechar} onSaved={fechar} /> : null}
      </LancLoteDialogo>

      <LancLoteDialogo open={historicoAberto} onOpenChange={(v) => { if (!v) fechar(); }} titulo={t("livestock.historicoDoBebedouro", "Histórico do Bebedouro")} lotes={doBebedouro} largo somenteLeitura>
        <BebedouroTimeline
          historico={historico}
          podeExcluir={podeExcluir === true}
          carregando={carregandoHistorico}
          erro={erroHistorico}
          causaDoErro={consultaHistorico.error}
          onTentarDeNovo={() => consultaHistorico.refetch()}
          bebedouroNome={nome}
        />
      </LancLoteDialogo>
    </>
  );
}
