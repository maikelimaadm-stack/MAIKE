import "@/styles/mapa-cadastro-formularios.css";
import { versaoVista } from "@/lib/offline/versaoVista";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  listarTodosPontosSuplementacao,
  listarPontosAtivos,
  listarTodosBebedouros,
  atualizarPonto,
  criarPontoSuplementacao,
  atualizarPontoSuplementacao,
  verificarRemocaoSuplementacao,
  removerPontoSuplementacao,
} from "@/services/mapaService";
import {
  listarTodosProdutos,
  listarTodosLocais,
  criarLocal,
  atualizarLocal,
  buscarLotesNotaPorCriterio,
  atualizarLoteNota,
  listarMovimentacoesRecentes,
  atualizarMovimentacao,
} from "@/services/estoqueMapaService";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/cadastro/base1/SelectDoMotor";
import { toast } from "sonner";
import { API_ERROR_CODES, ApiError, getApiErrorMessage } from "@/apis/_core/ApiError";
import { Check, X } from "lucide-react";
import SelecaoAreasMapa from "./SelecaoAreasMapa";
import SelecaoDepositoMapa from "./SelecaoDepositoMapa";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { normalizeText } from "../suplementacao/estoqueSuplementacaoUtils";
import useSetorAreas from "@/hooks/useSetorAreas";
import { atualizarBebedouro, criarBebedouro } from "@/services/bebedouroDataService";
import { BEBEDOURO_ORIGENS_AGUA, BEBEDOURO_TIPOS } from "@/services/bebedouroService";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import LancField from "@/components/cadastro/base1/LancField";
import {
  resolverSuplementacaoDoPonto,
  bebedourosDoPonto,
  categoriaDoRegistroSuplementacao,
  categoriaSuplementacaoDoTipo,
  tipoEhBebedouro,
} from "@/domain/mapa/ligacaoPontoReferencia";
import { montarPayloadBebedouro, montarPayloadSuplementacao } from "@/domain/mapa/payloadsPontoMapa";
import { conferirPonto, dadosDoPonto, informado, pontoVazio, CHAVES_DOS_PONTOS_GRAVADOS } from "@/domain/mapa/cadastroPontosEmLote";
import { areaDaPosicao } from "@/domain/mapa/setorPorPosicao";
import { gravarPontoNovo } from "@/services/pontosEmLoteService";
import { useTiposDePonto } from "./useTiposDePonto";
import { invalidarCachesDoMapa } from "./invalidarCachesMapa";
import { DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import { B1LinhaAcao } from "@/components/cadastro/base1/B1Linha";
import { useCelular } from "@/components/common/MobileSheet";
import { t } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;

/**
 * D-PROD-178: `capacidade_cocho_kg` (cocho e depósito) é o LIMITE — o máximo recomendado pelo proprietário, que pode
 * ser menor que a capacidade física (esta não é armazenada). `estoque_minimo_kg` (depósito) é o gatilho de reposição.
 *
 * D-PROD-370: o cadastro de ponto ficou simples, como o proprietário pediu: sem textos de instrução embaixo dos
 * campos, sem caixas de aviso, sem Observações e, no cocho, sem os campos de alerta (dias de reposição e sem
 * lançamento). Os valores desses campos continuam indo como estavam (padrão 3 e 10 dias no cocho novo; o que já
 * estava gravado no cocho editado), então nada muda no que o mapa calcula.
 */
/** `value` é o que se grava; `label`, o que se lê. */
const TIPOS_BEBEDOURO = [
  { value: "Caixa d’água", get label() { return t("inventory.caixaDAgua", "Caixa d’água"); } },
  { value: "Bebedouro australiano", get label() { return t("inventory.bebedouroAustraliano", "Bebedouro australiano"); } },
  { value: "Concreto", get label() { return t("inventory.concreto", "Concreto"); } },
  { value: "Tambor", get label() { return t("inventory.tambor", "Tambor"); } },
  { value: "Natural", get label() { return t("livestock.natural", "Natural"); } },
  { value: "Outro", get label() { return t("finance.outro", "Outro"); } },
];
const ORIGENS_AGUA = [
  { value: "Poço", get label() { return t("inventory.poco", "Poço"); } },
  { value: "Água encanada", get label() { return t("inventory.aguaEncanada", "Água encanada"); } },
  { value: "Mina", get label() { return t("inventory.minaDeAgua", "Mina"); } },
  { value: "Rio", get label() { return t("maps.rio", "Rio"); } },
  { value: "Represa", get label() { return t("inventory.represa", "Represa"); } },
  { value: "Rede", get label() { return t("inventory.redeDeAgua", "Rede"); } },
  { value: "Outro", get label() { return t("finance.outro", "Outro"); } },
];

export function ProdutoSuplementacaoSelect({ value, onChange }) {
  const empresaSelecionadaId = useEmpresaSelecionadaId();

  const { data: produtos = [] } = useQuery({
    queryKey: ["produtos-suplementacao", empresaSelecionadaId],
    queryFn: async () => {
      const all = await listarTodosProdutos();
      return all.filter((produto) => produto.empresa_id === empresaSelecionadaId && produto.tipo_uso === "Nutrição Animal");
    },
    enabled: !!empresaSelecionadaId
  });

  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-7 text-xs border-0 shadow-none focus:ring-0 bg-transparent">
        <SelectValue placeholder={t("inventory.selecioneOProduto", "Selecione o produto")} />
      </SelectTrigger>
      <SelectContent>
        {produtos.map((produto) =>
        <SelectItem key={produto.id} value={produto.nome_produto}>
            {produto.nome_produto}
          </SelectItem>
        )}
      </SelectContent>
    </Select>);

}

const createEmptyForm = pontoVazio;

export const FORMULARIO_PONTO_ID = "formulario-ponto-b1";

/**
 * Detalhes do ponto. `layout="registro"` (D-PROD-174): o registro do Cadastro de Pontos — sem cabeçalho e
 * sem botões próprios (quem salva é a barra do motor, pelo form `formId`), campos travados em `readOnly`.
 */
export default function FormularioPonto({
  coordenadas,
  onSave = (gravada) => void gravada,
  onCancel = () => {},
  item = null,
  onBatchUpdate = null,
  suggestedDepositoId = null,
  layout = "painel",
  formId = FORMULARIO_PONTO_ID,
  readOnly = false,
  onSalvandoChange = null,
  /** D-PROD-385: o tipo já escolhido no editor do mapa (ex.: "Cocho"); a pessoa pode trocar */
  tipoInicial = "",
  /**
   * D-PROD-471: com o formulário aberto em cima do Mapa Geral (o editor do mapa), "Selecionar no mapa" escolhe no
   * PRÓPRIO mapa, sem trocar de tela. `ativa`: o que está sendo escolhido; `pedir`: começa ou termina a escolha;
   * `toque`: o pasto ou o depósito tocado no mapa (`n` muda a cada toque); `aoMudar`: os pastos marcados, para o mapa
   * pintá-los. Sem isto (o Cadastro do Mapa, sem mapa atrás), vale a tela de seleção de sempre.
   * @type {null | { ativa: null | "areas" | "deposito", pedir: (tipo: null | "areas" | "deposito") => void, toque: null | { n: number, tipo: "area" | "deposito", item: any }, aoMudar: (ids: string[]) => void }}
   */
  escolhaNoMapa = null,
}) {
  const celular = useCelular();
  const empresaSelecionadaId = useEmpresaSelecionadaId();
  const queryClient = useQueryClient();
  const registro = layout === "registro";
  const [mostrarSelecaoAreasMapa, setMostrarSelecaoAreasMapa] = useState(false);
  const [mostrarSelecaoDepositoMapa, setMostrarSelecaoDepositoMapa] = useState(false);
  const [coordenadasGPS] = useState(coordenadas || item?.coordenadas || null);
  const tipoAtual = item?.tipo || "";
  const [progresso, setProgresso] = useState({ show: false, atual: 0, total: 0, mensagem: "" });
  const [formData, setFormData] = useState(() => ({ ...createEmptyForm(), tipo: item ? "" : tipoInicial || "" }));
  const [selecionouSetorManualmente, setSelecionouSetorManualmente] = useState(false);
  const [selecionouAreasManualmente, setSelecionouAreasManualmente] = useState(false);
  const loteJaPreenchidoRef = useRef(/** @type {any} */ (null));

  // D-PROD-405: os tipos do ponto (os ícones de Ponto e os nativos Cocho e Depósito), os mesmos do lote.
  const { iconesConfig, tiposPonto } = useTiposDePonto();
  const tipoSelecionado = formData.configuracao_icone_id ||
    tiposPonto.find((opcao) => normalizeText(opcao.categoria) === normalizeText(formData.tipo))?.valor || "";

  const { setores, areas, getAreasBySetor } = useSetorAreas(empresaSelecionadaId);

  const { data: pontosSuplementacao = [], isSuccess: pontosSuplementacaoLoaded } = useQuery({
    queryKey: ["pontos-suplementacao-form", empresaSelecionadaId],
    queryFn: async () => {
      const all = await listarTodosPontosSuplementacao();
      return all.filter((ponto) => ponto.empresa_id === empresaSelecionadaId && ponto.status === "Ativo");
    },
    enabled: !!empresaSelecionadaId
  });

  // Pontos de referência da empresa: dizem de quem é cada lugar, para um
  // cocho/depósito no lugar de OUTRO ponto não ligar a este pelo nome.
  const { data: pontosReferenciaForm = [], isSuccess: pontosReferenciaLoaded } = useQuery({
    queryKey: ["pontos-referencia-form", empresaSelecionadaId],
    queryFn: () => listarPontosAtivos(empresaSelecionadaId),
    enabled: !!empresaSelecionadaId
  });

  const { data: bebedourosForm = [] } = useQuery({
    queryKey: ["bebedouros-form", empresaSelecionadaId],
    queryFn: async () => {
      const all = await listarTodosBebedouros();
      return all.filter((bebedouro) => bebedouro.empresa_id === empresaSelecionadaId && bebedouro.ativo !== false);
    },
    enabled: !!empresaSelecionadaId
  });

  // Ligação pela regra única (empresa + categoria do tipo ATUAL do ponto + nome;
  // coordenadas desempatam; sigla sozinha nunca liga). O detalhe que a lista do
  // Cadastro de Pontos já resolveu (pontosComDetalhes) usa a mesma regra.
  const ligacaoSuplementacao = useMemo(() => {
    if (!item) return { registro: null, ambiguo: false };
    if (item.detalhe_suplementacao?.id) return { registro: item.detalhe_suplementacao, ambiguo: false };
    // Sem a lista de pontos não dá para saber de quem é cada lugar: a ligação
    // fica PENDENTE (o formulário espera e o salvar recusa) em vez de cair na
    // regra só por nome, que ligaria a sobra ao depósito de outro ponto.
    const precisaLigacao = categoriaSuplementacaoDoTipo(item.tipo) !== null;
    if (precisaLigacao && !pontosReferenciaLoaded) return { registro: null, ambiguo: false, pendente: true };
    return resolverSuplementacaoDoPonto(
      { ...item, empresa_id: item.empresa_id ?? empresaSelecionadaId },
      pontosSuplementacao,
      { outrosPontos: pontosReferenciaForm }
    );
  }, [item, pontosSuplementacao, pontosReferenciaForm, pontosReferenciaLoaded, empresaSelecionadaId]);
  const pontoSuplementacaoExistente = ligacaoSuplementacao.registro;

  // Bebedouro: SOMENTE pelo `ponto_referencia_id` (nome/sigla iguais não ligam).
  const bebedouroExistente = useMemo(() => {
    if (!item?.id) return null;
    return bebedourosDoPonto(item, bebedourosForm)[0] || null;
  }, [item, bebedourosForm]);

  const depositosDisponiveis = useMemo(() => {
    return pontosSuplementacao.filter((ponto) => normalizeText(ponto.categoria_ponto || "") === "DEPOSITO");
  }, [pontosSuplementacao]);



  // Ponto novo: o formulário só volta ao vazio quando o item MUDA — não quando
  // as áreas ou os cochos terminam de carregar (isso apagava o que já fora digitado).
  useEffect(() => {
    if (!item) setFormData({ ...createEmptyForm(), tipo: tipoInicial || "" });
    // o tipo inicial só vale ao abrir (a pessoa pode trocar depois)
  }, [item]);

  useEffect(() => {
    if (!item) return;

    // Para itens existentes que são cochosD depósitos, aguardar a query carregar antes de popular
    const tipoNorm = normalizeText(item.tipo || "");
    const precisaSupl = tipoNorm.includes("COCHO") || tipoNorm.includes("DEPOSITO");
    if (precisaSupl && (!pontosSuplementacaoLoaded || !pontosReferenciaLoaded)) return;

    const isBatchItem = Boolean(onBatchUpdate);
    // D-PROD-405: o ponto do lote só preenche quando o ponto MUDA — a lista de pastos ou de cochos relida (ao voltar
    // à janela, por exemplo) apagava o que a pessoa já tinha digitado nele
    if (isBatchItem && loteJaPreenchidoRef.current === item) return;
    loteJaPreenchidoRef.current = item;
    const doCadastro = isBatchItem ? null : pontoSuplementacaoExistente;
    setFormData({
      nome: item.nome || "",
      sigla: item.sigla || "",
      tipo: item.tipo || "",
      configuracao_icone_id: item.configuracao_icone_id || "",
      observacoes: item.observacoes || (!isBatchItem ? pontoSuplementacaoExistente?.observacoes : "") || "",
      produto_padrao: item.produto_padrao || (!isBatchItem ? pontoSuplementacaoExistente?.produto_padrao : "") || "",
      capacidade_cocho_kg: item.capacidade_cocho_kg || (!isBatchItem ? pontoSuplementacaoExistente?.capacidade_cocho_kg : "") || "",
      setor_id: item.setor_id || (!isBatchItem ? bebedouroExistente?.setor_id || pontoSuplementacaoExistente?.setor_id : "") || areas.find((area) => area.id === item.area_vinculada_id)?.setor_id || "",
      area_vinculada_id: item.area_vinculada_id || (!isBatchItem ? bebedouroExistente?.pasto_id || pontoSuplementacaoExistente?.area_vinculada_id : "") || "",
      area_vinculada_ids: item.area_vinculada_ids?.length ? item.area_vinculada_ids : (!isBatchItem && bebedouroExistente?.area_vinculada_ids?.length ? bebedouroExistente.area_vinculada_ids : (!isBatchItem && pontoSuplementacaoExistente?.area_vinculada_ids?.length ? pontoSuplementacaoExistente.area_vinculada_ids : [])),
      deposito_origem_id: item.deposito_origem_id || (!isBatchItem ? pontoSuplementacaoExistente?.deposito_origem_id : "") || "",
      metragem_cocho_m: item.metragem_cocho_m || (!isBatchItem ? pontoSuplementacaoExistente?.metragem_cocho_m : "") || "",
      cobertura_cocho: item.cobertura_cocho || (!isBatchItem ? pontoSuplementacaoExistente?.cobertura_cocho : "") || "",
      consumo_ideal_por_cabeca_kg: item.consumo_ideal_por_cabeca_kg || (!isBatchItem ? pontoSuplementacaoExistente?.consumo_ideal_por_cabeca_kg : "") || "",
      limite_minimo_consumo: item.limite_minimo_consumo || (!isBatchItem ? pontoSuplementacaoExistente?.limite_minimo_consumo : "") || "",
      limite_maximo_consumo: item.limite_maximo_consumo || (!isBatchItem ? pontoSuplementacaoExistente?.limite_maximo_consumo : "") || "",
      dias_alerta_reposicao: informado(item.dias_alerta_reposicao, doCadastro?.dias_alerta_reposicao, "3"),
      estoque_minimo_kg: informado(item.estoque_minimo_kg, doCadastro?.estoque_minimo_kg),
      alerta_sem_lancamento_dias: informado(item.alerta_sem_lancamento_dias, doCadastro?.alerta_sem_lancamento_dias, "10"),
      // D-PROD-405: o ponto do lote reabre com os dados de bebedouro que já tinha (antes voltavam ao padrão e o
      // "Confirmar" seguinte gravava a capacidade vazia)
      tipo_bebedouro: (isBatchItem ? item.tipo_bebedouro : bebedouroExistente?.tipo) || "Bebedouro australiano",
      capacidade_agua_litros: (isBatchItem ? item.capacidade_agua_litros : bebedouroExistente?.capacidade_litros) || "",
      origem_agua: (isBatchItem ? item.origem_agua : bebedouroExistente?.origem_agua) || "Poço",
      dias_limpeza_personalizado: informado(isBatchItem ? item.dias_limpeza_personalizado : bebedouroExistente?.dias_limpeza_personalizado, "30"),
      dias_inspecao_personalizado: informado(isBatchItem ? item.dias_inspecao_personalizado : bebedouroExistente?.dias_inspecao_personalizado, "7")
    });
  }, [item, pontoSuplementacaoExistente, bebedouroExistente, areas, pontosSuplementacaoLoaded, pontosReferenciaLoaded]);

  const toggleAreaVinculada = (areaId, checked) => {
    setSelecionouAreasManualmente(true);
    setFormData((prev) => {
      const atuais = Array.isArray(prev.area_vinculada_ids) ? prev.area_vinculada_ids : [];
      const proximas = checked ? Array.from(new Set([...atuais, areaId])) : atuais.filter((id) => id !== areaId);
      return {
        ...prev,
        area_vinculada_ids: proximas,
        area_vinculada_id: proximas[0] || ""
      };
    });
  };

  // D-PROD-471: o toque do mapa, na escolha feita em cima do Mapa Geral. O pasto marca ou desmarca (e o setor segue o
  // primeiro pasto, como na tela de seleção); o depósito é um só: escolheu, a escolha termina.
  const toqueVistoRef = useRef(escolhaNoMapa?.toque?.n || 0);
  const toqueDoMapa = escolhaNoMapa?.toque || null;
  useEffect(() => {
    if (!toqueDoMapa || toqueDoMapa.n === toqueVistoRef.current) return;
    toqueVistoRef.current = toqueDoMapa.n;
    const id = toqueDoMapa.item?.id;
    if (!id) return;
    if (toqueDoMapa.tipo === "area") {
      setSelecionouAreasManualmente(true);
      setFormData((prev) => {
        const atuais = Array.isArray(prev.area_vinculada_ids) ? prev.area_vinculada_ids : [];
        const proximas = atuais.includes(id) ? atuais.filter((outro) => outro !== id) : [...atuais, id];
        const primeira = areas.find((area) => area.id === proximas[0]);
        return { ...prev, area_vinculada_ids: proximas, area_vinculada_id: proximas[0] || "", setor_id: primeira?.setor_id || prev.setor_id };
      });
      return;
    }
    const deposito = depositosDisponiveis.find((ponto) => ponto.id === id);
    if (!deposito) {
      toast.error(t("inventory.esteDepositoNaoEstaNaListaDe", "Este depósito não está na lista de depósitos ativos."));
      return;
    }
    setFormData((prev) => ({ ...prev, deposito_origem_id: deposito.id }));
    toast.success(deposito.nome_ponto ? t("inventory.depositoEscolhido2", "Depósito {{nome_ponto}} escolhido", { nome_ponto: deposito.nome_ponto }) : t("inventory.depositoEscolhido", "Depósito escolhido"));
    escolhaNoMapa?.pedir(null);
    // só o toque novo conta (as listas relidas não repetem a escolha)
  }, [toqueDoMapa]);
  const idsMarcados = formData.area_vinculada_ids;
  const avisarMarcados = escolhaNoMapa?.aoMudar;
  useEffect(() => {
    avisarMarcados?.(Array.isArray(idsMarcados) ? idsMarcados : []);
  }, [idsMarcados, avisarMarcados]);
  /** "Selecionar no mapa": no editor do mapa, escolhe no próprio mapa; fora dele, abre a tela de seleção */
  const selecionarNoMapa = (/** @type {"areas" | "deposito"} */ tipo) => {
    if (escolhaNoMapa) escolhaNoMapa.pedir(escolhaNoMapa.ativa === tipo ? null : tipo);
    else if (tipo === "areas") setMostrarSelecaoAreasMapa(true);
    else setMostrarSelecaoDepositoMapa(true);
  };
  const rotuloSelecionar = (/** @type {"areas" | "deposito"} */ tipo) => (escolhaNoMapa?.ativa === tipo ? t("inventory.concluirEscolha", "Concluir escolha") : t("inventory.selecionarNoMapa", "Selecionar no mapa"));

  useEffect(() => {
    // Só sincroniza setor com área quando não está editando um item existente
    if (item) return;
    const areaPrincipal = areas.find((area) => area.id === formData.area_vinculada_id);
    if (areaPrincipal && formData.setor_id !== areaPrincipal.setor_id) {
      setFormData((prev) => ({ ...prev, setor_id: areaPrincipal.setor_id || "" }));
    }
  }, [areas, formData.area_vinculada_id, formData.setor_id, item]);

  useEffect(() => {
    if (!item && !onBatchUpdate) {
      setSelecionouSetorManualmente(false);
      setSelecionouAreasManualmente(false);
    }
  }, [item, onBatchUpdate, coordenadasGPS, coordenadas]);

  useEffect(() => {
    // Detecção automática de área só para pontos NOVOS (sem item existente)
    if (item) return;
    const pontoCoords = coordenadasGPS || coordenadas;
    if (!pontoCoords || !areas.length) return;

    // D-PROD-405: a mesma regra do lote (o pasto em que o ponto caiu)
    const detectada = areaDaPosicao(pontoCoords, areas);

    if (detectada) {
      setFormData((prev) => {
        const proximasMudancas = {};
        const areaIds = Array.isArray(prev.area_vinculada_ids) ? prev.area_vinculada_ids : [];
        const isCochoOuBebedouro = normalizeText(prev.tipo || tipoAtual).includes("COCHO") || normalizeText(prev.tipo || tipoAtual).includes("BEBEDOURO");

        if (detectada.setor_id && (!prev.setor_id || !selecionouSetorManualmente) && prev.setor_id !== detectada.setor_id) {
          proximasMudancas.setor_id = detectada.setor_id;
        }

        if (isCochoOuBebedouro && !selecionouAreasManualmente) {
          const mesmaAreaUnica = areaIds.length === 1 && areaIds[0] === detectada.id;
          if (!mesmaAreaUnica || prev.area_vinculada_id !== detectada.id) {
            proximasMudancas.area_vinculada_id = detectada.id;
            proximasMudancas.area_vinculada_ids = [detectada.id];
          }
        }

        return Object.keys(proximasMudancas).length ? { ...prev, ...proximasMudancas } : prev;
      });
    }
  }, [coordenadasGPS, coordenadas, areas, selecionouSetorManualmente, selecionouAreasManualmente, tipoAtual, item]);



  const ehCocho = normalizeText(formData.tipo).includes("COCHO");
  const ehDeposito = normalizeText(formData.tipo).includes("DEPOSITO");
  const ehBebedouro = normalizeText(formData.tipo).includes("BEBEDOURO");
  const areasDoSetor = formData.setor_id ? getAreasBySetor(formData.setor_id) : [];

  /** O ponto como a última tentativa de salvar o deixou (os passos seguintes podem falhar). */
  const pontoJaGravado = useRef(null);
  const createPontoMutation = useMutation({
    mutationFn: async (/** @type {any} */ data) => {
      if (!item) {
        // D-PROD-405: o ponto NOVO grava pela mesma regra do lote (ponto, bebedouro ou cocho/depósito, e o desfazer
        // do ponto se o resto falha).
        const passos = {
          ponto: { atual: 1, mensagem: t("inventory.criandoPontoDeReferencia", "Criando ponto de referência...") },
          bebedouro: { atual: 2, mensagem: t("inventory.configurandoBebedouro", "Configurando bebedouro...") },
          suplementacao: { atual: 2, mensagem: data.tipo_categoria === "DEPOSITO" ? t("inventory.configurandoDeposito", "Configurando depósito...") : t("inventory.configurandoCocho", "Configurando cocho...") },
        };
        return gravarPontoNovo(
          data,
          { empresaId: empresaSelecionadaId, areas, setores, iconesConfig, depositos: depositosDisponiveis, coordenadas: coordenadasGPS || coordenadas },
          (passo) => setProgresso({ show: true, atual: passos[passo].atual, total: 2, mensagem: passos[passo].mensagem }),
        );
      }
      const configIcone = iconesConfig.find((icone) => icone.id === data.configuracao_icone_id) ||
      iconesConfig.find((icone) => normalizeText(icone.categoria) === normalizeText(data.tipo));
      const novaCategoria = data.tipo_categoria || null;
      const novoEhBebedouro = tipoEhBebedouro(data.tipo);
      const coordenadasPonto = coordenadasGPS || coordenadas;

      // ── Ponto que já existe: conferências antes de gravar qualquer coisa ──
      if (ligacaoSuplementacao.pendente) throw new Error(t("inventory.aLigacaoDestePontoComOCocho", "A ligação deste ponto com o cocho/depósito ainda está carregando. Aguarde um instante e salve de novo (se continuar, recarregue a página). Nada foi alterado."));
      if (ligacaoSuplementacao.ambiguo) throw new Error(t("inventory.haMaisDeUmCochoDepositoCom", "Há mais de um cocho/depósito com o mesmo nome deste ponto nesta fazenda e não foi possível saber qual é o dele. Nada foi alterado."));
      // Trocar o tipo (cocho ↔ depósito, ou deixar de ser cocho/depósito) remove o
      // registro antigo — nunca o reaproveita com outra categoria. Com histórico, bloqueia.
      const suplementacaoAntiga = pontoSuplementacaoExistente;
      const removerSuplementacaoAntiga = Boolean(suplementacaoAntiga) &&
        categoriaDoRegistroSuplementacao(suplementacaoAntiga) !== novaCategoria;
      if (removerSuplementacaoAntiga) {
        try {
          await verificarRemocaoSuplementacao(suplementacaoAntiga);
        } catch (erro) {
          if (erro?.code === "MAPA_DELETE_BLOCKED") throw new Error(t("inventory.naoEPossivelTrocarOTipoDeste", "Não é possível trocar o tipo deste ponto: o cocho/depósito dele tem histórico (leituras, lançamentos ou estoque). Nada foi alterado."));
          throw erro;
        }
      }
      const suplementacaoParaAtualizar = removerSuplementacaoAntiga ? null : suplementacaoAntiga;
      // D-PROD-316: a versão do cocho/depósito que a pessoa abriu; o servidor só grava se ele ainda está nela.
      let versaoDoPonto = suplementacaoParaAtualizar?.updated_date ?? null;

      setProgresso({ show: true, atual: 1, total: 3, mensagem: t("inventory.atualizandoPontoDeReferencia", "Atualizando ponto de referência...") });

      // `numero_ponto` do ponto de referência é do servidor (sequência do tenant).
      // O bebedouro ligado a este ponto. Outra pessoa o alterou depois que ele foi aberto: para antes de gravar qualquer parte.
      const ligados = bebedourosDoPonto({ id: item.id }, await listarTodosBebedouros());
      const bebedouroVisto = /** @type {any} */ (versaoVista(bebedouroExistente)).versao_esperada;
      const bebedouroAgora = ligados.find((b) => b.id === bebedouroExistente?.id);
      if (novoEhBebedouro && bebedouroVisto && bebedouroAgora && !bebedouroAgora._isOffline && bebedouroAgora.updated_date !== bebedouroVisto) {
        throw new ApiError(API_ERROR_CODES.REGISTRO_VERSAO_CONFLITO, { operation: "salvarPonto", resource: "Bebedouro" });
      }

      const payloadPonto = {
        nome: data.nome,
        sigla: data.sigla,
        tipo: data.tipo,
        configuracao_icone_id: data.configuracao_icone_id || null,
        icone_url: configIcone?.icone_url || null,
        sub_icone_url: configIcone?.sub_icone_url || null,
        observacoes: data.observacoes,
        empresa_id: empresaSelecionadaId,
        ativo: true,
        cor: configIcone?.cor_padrao || "#0066ff",
        coordenadas: coordenadasPonto
      };

      // D-PROD-344: a versão do ponto que a pessoa abriu; o servidor só grava se ele ainda está nela.
      const pontoReferencia = await atualizarPonto(item.id, { ...payloadPonto, ...versaoVista(pontoJaGravado.current?.id === item.id ? pontoJaGravado.current : item) });
      // se o cocho/depósito falhar adiante, salvar de novo aqui parte desta versão, não da que a pessoa abriu
      if (pontoReferencia?.updated_date) pontoJaGravado.current = pontoReferencia;
      const pontoReferenciaId = pontoReferencia?.id || item.id;
      /** Local do depósito NOVO, criado pelo servidor junto com o depósito. */
      let localNovo = null;

      // o bebedouro ligado pelo id do ponto: atualizado, criado ou (deixou de ser bebedouro) inativado
      if (novoEhBebedouro) {
        const payloadBebedouro = montarPayloadBebedouro({
          data, pontoReferenciaId, empresaId: empresaSelecionadaId, areas, setores, coordenadas: coordenadasPonto,
        });
        if (ligados[0]) await atualizarBebedouro(ligados[0].id, { ...payloadBebedouro, ...versaoVista(ligados[0]) });
        else await criarBebedouro(payloadBebedouro);
      } else {
        // Deixou de ser bebedouro: o cadastro do bebedouro é inativado (o histórico fica).
        for (const bebedouro of ligados.filter((b) => b.ativo !== false)) {
          await atualizarBebedouro(bebedouro.id, { ativo: false, status: "Inativo" });
        }
      }

      if (removerSuplementacaoAntiga) {
        setProgresso({ show: true, atual: 2, total: 3, mensagem: t("inventory.removendoOCochoDepositoAnterior", "Removendo o cocho/depósito anterior...") });
        await removerPontoSuplementacao(suplementacaoAntiga.id);
      }

      if (!novaCategoria) return pontoReferencia;

      setProgresso({ show: true, atual: 2, total: 3, mensagem: novaCategoria === "DEPOSITO" ? t("inventory.configurandoDeposito", "Configurando depósito...") : t("inventory.configurandoCocho", "Configurando cocho...") });

      const pontosSuplementacaoEmpresa = await listarTodosPontosSuplementacao();
      const pontosAtivosEmpresa = pontosSuplementacaoEmpresa.filter((ponto) => ponto.empresa_id === empresaSelecionadaId && ponto.status === "Ativo");
      let localEstoqueId = suplementacaoParaAtualizar?.local_estoque_id || null;
      let localEstoqueNome = suplementacaoParaAtualizar?.local_estoque_nome || null;

      if (novaCategoria === "DEPOSITO") {
        const descricaoLocal = `DEPÓSITO DE SUPLEMENTAÇÃO - ${data.nome}`;

        if (!localEstoqueId && suplementacaoParaAtualizar) {
          const locais = await listarTodosLocais();
          const nomesAntigos = [
            suplementacaoParaAtualizar.local_estoque_nome,
            suplementacaoParaAtualizar.nome_ponto,
            item?.nome
          ].filter(Boolean).map(normalizeText);
          const localExistente = locais.find((local) =>
            nomesAntigos.includes(normalizeText(local.nome)) ||
            nomesAntigos.includes(normalizeText(String(local.descricao || "").replace("DEPÓSITO DE SUPLEMENTAÇÃO -", "")))
          );
          if (localExistente) {
            localEstoqueId = localExistente.id;
            // D-PROD-137 (F6): pelo Mapa Cadastro o servidor só renomeia o local JÁ
            // ligado a um depósito. Depósito legado sem vínculo: grava o vínculo
            // antes de renomear (senão o PATCH do local é recusado com 403).
            const vinculado = await atualizarPontoSuplementacao(suplementacaoParaAtualizar.id, {
              categoria_ponto: "DEPOSITO",
              local_estoque_id: localExistente.id,
              local_estoque_nome: localExistente.nome,
              ...(versaoDoPonto ? { versao_esperada: versaoDoPonto } : {})
            });
            // D-PROD-316: o vínculo é o primeiro passo desta mesma gravação; o próximo vai com a versão nova.
            versaoDoPonto = vinculado?.updated_date ?? null;
          }
        }

        if (localEstoqueId) {
          await atualizarLocal(localEstoqueId, { nome: data.nome, descricao: descricaoLocal });
          localEstoqueNome = data.nome;

          const [lotesEstoque, movimentacoesEstoque] = await Promise.all([
            buscarLotesNotaPorCriterio({ local_estoque_id: localEstoqueId }),
            listarMovimentacoesRecentes()
          ]);

          await Promise.all([
            ...lotesEstoque.map((lote) => atualizarLoteNota(lote.id, { local_estoque_nome: data.nome })),
            ...movimentacoesEstoque
              .filter((mov) => mov.local_estoque_origem === localEstoqueId || mov.local_estoque_destino === localEstoqueId)
              .map((mov) => atualizarMovimentacao(mov.id, {
                ...(mov.local_estoque_origem === localEstoqueId ? { local_origem: data.nome } : {}),
                ...(mov.local_estoque_destino === localEstoqueId ? { local_destino: data.nome } : {})
              }))
          ]);
        } else if (!suplementacaoParaAtualizar) {
          // Depósito novo: o servidor cria o local na MESMA transação do depósito,
          // então uma falha do depósito não deixa local órfão.
          localNovo = { nome: data.nome, descricao: descricaoLocal };
        } else {
          const localCriado = await criarLocal({ nome: data.nome, descricao: descricaoLocal });
          localEstoqueId = localCriado.id;
          localEstoqueNome = localCriado.nome;
        }
      }

      // `numero_ponto` do cocho/depósito é do servidor: sequência do tenant, na
      // transação da criação (antes o navegador calculava e colidia no unique).
      const payloadSuplementacao = montarPayloadSuplementacao({
        data,
        empresaId: empresaSelecionadaId,
        areas,
        setores,
        depositoOrigem: depositosDisponiveis.find((ponto) => ponto.id === data.deposito_origem_id) || null,
        localEstoqueId,
        localEstoqueNome,
        coordenadas: coordenadasPonto,
      });

      const registroSuplementacao = suplementacaoParaAtualizar ?
      await atualizarPontoSuplementacao(suplementacaoParaAtualizar.id, versaoDoPonto ? { ...payloadSuplementacao, versao_esperada: versaoDoPonto } : payloadSuplementacao) :
      await criarPontoSuplementacao(localNovo ? { ...payloadSuplementacao, local_estoque: localNovo } : payloadSuplementacao);

      if (novaCategoria === "DEPOSITO") {
        setProgresso({ show: true, atual: 3, total: 3, mensagem: t("inventory.atualizandoCochosVinculados", "Atualizando cochos vinculados...") });
        const cochosRelacionados = pontosAtivosEmpresa.filter((ponto) => ponto.deposito_origem_id === registroSuplementacao.id);
        for (const cocho of cochosRelacionados) {
          await atualizarPontoSuplementacao(cocho.id, { deposito_origem_nome: data.nome });
        }
      }

      return pontoReferencia;
    },
    onSuccess: () => {
      setProgresso({ show: false, atual: 0, total: 0, mensagem: "" });
      invalidarCachesDoMapa(queryClient, CHAVES_DOS_PONTOS_GRAVADOS);
      window.dispatchEvent(new CustomEvent("atualizar-mapa"));
      toast.success(item ? t("inventory.pontoAtualizadoComSucesso", "Ponto atualizado com sucesso.") : t("inventory.pontoCadastradoComSucesso", "Ponto cadastrado com sucesso."));
      onSave();
    },
    onError: (error) => {
      setProgresso({ show: false, atual: 0, total: 0, mensagem: "" });
      // D-PROD-316: o conflito de versão diz quem alterou e quando (a mensagem vem dos detalhes do servidor).
      toast.error(getApiErrorMessage(error, error?.message || t("inventory.erroAoSalvarOPonto", "Erro ao salvar o ponto.")));
    }
  });

  // A barra do motor (registro) mostra "Salvando…" enquanto o ponto grava (D-PROD-174).
  useEffect(() => {
    onSalvandoChange?.(progresso.show || createPontoMutation.isPending);
  }, [progresso.show, createPontoMutation.isPending, onSalvandoChange]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (readOnly) return;

    // D-PROD-405: os campos obrigatórios e os dados gravados são os mesmos do lote (`cadastroPontosEmLote`)
    const falta = conferirPonto(formData, { temLugar: Boolean(coordenadasGPS || coordenadas) });
    if (falta) {
      toast.error(falta);
      return;
    }
    const dados = dadosDoPonto(formData);
    if (onBatchUpdate) {
      onBatchUpdate(dados);
      return;
    }
    createPontoMutation.mutate(dados);
  };


  if (mostrarSelecaoAreasMapa) {
    return (
      <SelecaoAreasMapa
        selectionMode
        selectedIds={formData.area_vinculada_ids}
        onClose={() => setMostrarSelecaoAreasMapa(false)}
        onConfirmSelection={(ids) => {
          setSelecionouAreasManualmente(true);
          const primeiraArea = areas.find((area) => area.id === ids[0]);
          setFormData((prev) => ({
            ...prev,
            area_vinculada_ids: ids,
            area_vinculada_id: ids[0] || "",
            setor_id: primeiraArea?.setor_id || prev.setor_id
          }));
          setMostrarSelecaoAreasMapa(false);
        }} />);
  }

  if (mostrarSelecaoDepositoMapa) {
    return (
      <SelecaoDepositoMapa
        cochoCoords={coordenadasGPS || coordenadas || item?.coordenadas || null}
        depositoSelecionadoId={formData.deposito_origem_id}
        onSelect={(depositoId) => setFormData((prev) => ({ ...prev, deposito_origem_id: depositoId }))}
        onClose={() => setMostrarSelecaoDepositoMapa(false)}
      />);
  }

  return (
    <>
      <div className={registro ? "w-full" : "bg-card text-card-foreground rounded-[var(--ds-r-campo)] border shadow-[var(--ds-s1)] border-[var(--ds-borda)]"}>
        {registro ? null : (
        <div className="flex flex-col space-y-1.5 p-6 bg-[var(--ds-superficie-2)] border-b py-1 px-1">
          <div className="text-sm font-semibold text-[var(--ds-texto)]">{item ? t("inventory.editarPonto", "Editar Ponto") : t("inventory.novoPonto2", "Novo Ponto")}</div>
        </div>
        )}
        <div className={registro ? "" : "p-1"}>
          <form id={formId} onSubmit={handleSubmit} className="mk-mapa-form mk-mapa-form--ponto space-y-3" data-testid="b1-form-ponto" data-densidade={registro ? DENSIDADE_BASE1 : undefined}>
          <fieldset disabled={readOnly} className="contents">
        <div className="mk-mapa-form__grid grid grid-cols-1 lg:grid-cols-2 gap-3">
          <FL label={t("inventory.nomeDoPonto", "Nome do ponto")} required><Input value={formData.nome} onChange={(e) => setFormData((prev) => ({ ...prev, nome: e.target.value }))} className="h-7 text-xs uppercase border-0 shadow-none focus-visible:ring-0 bg-transparent" required /></FL>
          <FL label={t("inventory.sigla", "Sigla")}><Input value={formData.sigla} onChange={(e) => setFormData((prev) => ({ ...prev, sigla: e.target.value }))} className="h-7 text-xs uppercase border-0 shadow-none focus-visible:ring-0 bg-transparent" maxLength={10} /></FL>
        </div>
        <FL label={t("inventory.tipoDoPonto", "Tipo do ponto")} required>
          <Select value={tipoSelecionado} onValueChange={(value) => {const opcao = tiposPonto.find((tipo) => tipo.valor === value);if (opcao) setFormData((prev) => ({ ...prev, configuracao_icone_id: opcao.iconeId, tipo: opcao.categoria }));}}>
            <SelectTrigger className="h-7 text-xs border-0 shadow-none focus:ring-0 bg-transparent"><SelectValue placeholder={t("inventory.selecioneOTipoDoPonto", "Selecione o tipo do ponto")} /></SelectTrigger>
            <SelectContent>{tiposPonto.map((opcao) => <SelectItem key={opcao.valor} value={opcao.valor}>{mostrarGravado(opcao.categoria)}</SelectItem>)}</SelectContent>
          </Select>
        </FL>

        {ehCocho &&
            <div className="mk-mapa-form__secao space-y-3 border-t pt-3">
            <div className={celular ? "b1l-secao b1l-secao--dentro" : "text-xs font-semibold text-[var(--ds-texto)]"}>{t("inventory.dadosDoCocho", "Dados do Cocho")}</div>

            <div className="mk-mapa-form__grid grid grid-cols-1 lg:grid-cols-2 gap-3">
              <FL label={t("inventory.setor", "Setor")} required>
                <Select value={formData.setor_id || '__none__'} onValueChange={(value) => {
                  setSelecionouSetorManualmente(true);
                  setSelecionouAreasManualmente(true);
                  setFormData((prev) => ({ ...prev, setor_id: value === '__none__' ? '' : value, area_vinculada_id: '', area_vinculada_ids: [] }));
                }}>
                  <SelectTrigger className="h-7 text-xs border-0 shadow-none focus:ring-0 bg-transparent"><SelectValue placeholder={t("inventory.selecioneOSetor", "Selecione o setor")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{t("common.selecione", "Selecione")}</SelectItem>
                    {setores.map((setor) => <SelectItem key={setor.id} value={setor.id}>{setor.nome}</SelectItem>)}
                  </SelectContent>
                </Select>
              </FL>
              {celular ? (
                // MODELO BASE1 DO CELULAR: marcar vários é a linha de escolha com caixas; "Selecionar no mapa" é a linha de ação.
                <>
                  <FL label={t("inventory.pastosDoCocho2", "Pastos do cocho")} required>
                    <B1MultiSelecao
                      rotulo={t("inventory.pastosDoCocho2", "Pastos do cocho")}
                      opcoes={areasDoSetor.map((area) => ({ value: area.id, label: area.nome || area.area_vinculada_nome || t("inventory.area2", "ÁREA {{numero}}", { numero: area.numero_area || "" }).trim() }))}
                      valor={Array.isArray(formData.area_vinculada_ids) ? formData.area_vinculada_ids : []}
                      onChange={(proximos) => {
                        setSelecionouAreasManualmente(true);
                        setFormData((prev) => ({ ...prev, area_vinculada_ids: proximos, area_vinculada_id: proximos[0] || "" }));
                      }}
                      placeholder={t("common.escolher", "Escolher")}
                    />
                  </FL>
                  <B1LinhaAcao rotulo={rotuloSelecionar("areas")} aoTocar={() => selecionarNoMapa("areas")} semIcone testId="ponto-selecionar-pastos" />
                </>
              ) : (
                <div className="space-y-1 lg:col-span-2">
                  <Label className="text-xs">{t("inventory.pastosDoCocho", "Pastos do cocho *")}</Label>
                  <div className="rounded-[var(--ds-r-campo)] border border-[var(--ds-borda)] p-3 space-y-2">
                    <div className="flex items-center justify-end gap-2 flex-wrap">
                      <Button type="button" variant="outline" size="sm" className="h-7 text-xs" data-testid="ponto-selecionar-pastos" onClick={() => selecionarNoMapa("areas")}>{rotuloSelecionar("areas")}</Button>
                    </div>
                    <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto pr-1">
                      {areasDoSetor.map((area) => {
                          const checked = formData.area_vinculada_ids?.includes(area.id);
                          const nomeArea = area.nome || area.area_vinculada_nome || t("inventory.area2", "ÁREA {{numero}}", { numero: area.numero_area || "" }).trim();
                          const descricaoMapa = [area.numero_area ? t("inventory.mapa", "MAPA {{numero}}", { numero: area.numero_area }) : null, area.setor_nome || null].filter(Boolean).join(" • ");
                          return (
                            <label key={area.id} className="flex items-start gap-2 py-1 text-xs cursor-pointer group">
                            <Checkbox checked={checked} onCheckedChange={(value) => toggleAreaVinculada(area.id, Boolean(value))} className="mt-0.5" />
                            <span className="flex flex-col leading-tight">
                              <span className="font-medium text-[var(--ds-texto)] group-hover:text-[var(--ds-acento-texto)] transition-colors">{nomeArea}</span>
                            
                            </span>
                          </label>);

                        })}
                    </div>
                  </div>
                </div>
              )}

              {celular ? (
                // MODELO BASE1 DO CELULAR: o depósito é uma linha de escolha; "Selecionar no mapa" é a linha de ação.
                <>
                  <FL label={t("inventory.depositoDeOndeSaiOProduto2", "Depósito de onde sai o produto")} required>
                  <Select value={formData.deposito_origem_id || "__none__"} onValueChange={(value) => setFormData((prev) => ({ ...prev, deposito_origem_id: value === "__none__" ? "" : value }))}>
                    <SelectTrigger className="h-7 text-xs border-0 shadow-none focus:ring-0 bg-transparent"><SelectValue placeholder={t("inventory.selecioneODeposito", "Selecione o depósito")} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">{depositosDisponiveis.length ? t("inventory.selecioneODeposito", "Selecione o depósito") : t("inventory.nenhumDepositoCadastrado", "Nenhum depósito cadastrado")}</SelectItem>
                      {depositosDisponiveis.map((deposito) => <SelectItem key={deposito.id} value={deposito.id}>{deposito.nome_ponto}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  </FL>
                  <B1LinhaAcao rotulo={rotuloSelecionar("deposito")} aoTocar={() => selecionarNoMapa("deposito")} semIcone testId="ponto-selecionar-deposito" />
                </>
              ) : (
                <div className="space-y-1 lg:col-span-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <Label className="text-xs">{t("inventory.depositoDeOndeSaiOProduto", "Depósito de onde sai o produto *")}</Label>
                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs" data-testid="ponto-selecionar-deposito" onClick={() => selecionarNoMapa("deposito")}>{rotuloSelecionar("deposito")}</Button>
                  </div>
                  <div className="rounded-[var(--ds-r-campo)] border border-[var(--ds-borda)]">
                    <Select value={formData.deposito_origem_id || "__none__"} onValueChange={(value) => setFormData((prev) => ({ ...prev, deposito_origem_id: value === "__none__" ? "" : value }))}>
                      <SelectTrigger className="h-7 text-xs border-0 shadow-none focus:ring-0 bg-transparent"><SelectValue placeholder={t("inventory.selecioneODeposito", "Selecione o depósito")} /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">{depositosDisponiveis.length ? t("inventory.selecioneODeposito", "Selecione o depósito") : t("inventory.nenhumDepositoCadastrado", "Nenhum depósito cadastrado")}</SelectItem>
                        {depositosDisponiveis.map((deposito) => <SelectItem key={deposito.id} value={deposito.id}>{deposito.nome_ponto}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>

                </div>
              )}
              <FL label={t("inventory.produtoPadrao", "Produto padrão")}>
                <ProdutoSuplementacaoSelect value={formData.produto_padrao} onChange={(value) => setFormData((prev) => ({ ...prev, produto_padrao: value }))} />
              </FL>
              <FL label={t("inventory.limiteDoCochoKg", "Limite do cocho (kg)")} required>
                <Input type="number" step="0.01" value={formData.capacidade_cocho_kg} onChange={(e) => setFormData((prev) => ({ ...prev, capacidade_cocho_kg: e.target.value }))} className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 bg-transparent" />
              </FL>
              <FL label={t("inventory.metragemDoCochoM", "Metragem do cocho (m)")} required>
                <Input type="number" step="0.01" value={formData.metragem_cocho_m} onChange={(e) => setFormData((prev) => ({ ...prev, metragem_cocho_m: e.target.value }))} className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 bg-transparent" />
              </FL>
              <FL label={t("inventory.cobertura", "Cobertura")} required>
                <Select value={formData.cobertura_cocho} onValueChange={(value) => setFormData((prev) => ({ ...prev, cobertura_cocho: value }))}>
                  <SelectTrigger className="h-7 text-xs border-0 shadow-none focus:ring-0 bg-transparent"><SelectValue placeholder={t("common.selecione", "Selecione")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Coberto">{t("inventory.coberto", "Coberto")}</SelectItem>
                    <SelectItem value="Não Coberto">{t("inventory.naoCoberto", "Não Coberto")}</SelectItem>
                  </SelectContent>
                </Select>
              </FL>
            </div>

          </div>
            }

        {ehBebedouro &&
            <div className="mk-mapa-form__secao space-y-3 border-t pt-3">
            <div className={celular ? "b1l-secao b1l-secao--dentro" : "text-xs font-semibold text-[var(--ds-texto)]"}>{t("inventory.dadosDoBebedouro", "Dados do Bebedouro")}</div>
            <div className="mk-mapa-form__grid grid grid-cols-1 lg:grid-cols-2 gap-3">
              <FL label={t("inventory.setor", "Setor")} required>
                <Select value={formData.setor_id || '__none__'} onValueChange={(value) => {
                  setSelecionouSetorManualmente(true);
                  setSelecionouAreasManualmente(true);
                  setFormData((prev) => ({ ...prev, setor_id: value === '__none__' ? '' : value, area_vinculada_id: '', area_vinculada_ids: [] }));
                }}>
                  <SelectTrigger className="h-7 text-xs border-0 shadow-none focus:ring-0 bg-transparent"><SelectValue placeholder={t("inventory.selecioneOSetor", "Selecione o setor")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{t("common.selecione", "Selecione")}</SelectItem>
                    {setores.map((setor) => <SelectItem key={setor.id} value={setor.id}>{setor.nome}</SelectItem>)}
                  </SelectContent>
                </Select>
              </FL>
              {celular ? (
                // MODELO BASE1 DO CELULAR: marcar vários é a linha de escolha com caixas; "Selecionar no mapa" é a linha de ação.
                <>
                  <FL label={t("inventory.pastosDoBebedouro2", "Pastos do bebedouro")} required>
                    <B1MultiSelecao
                      rotulo={t("inventory.pastosDoBebedouro2", "Pastos do bebedouro")}
                      opcoes={areasDoSetor.map((area) => ({ value: area.id, label: area.nome || area.area_vinculada_nome || t("inventory.area2", "ÁREA {{numero}}", { numero: area.numero_area || "" }).trim() }))}
                      valor={Array.isArray(formData.area_vinculada_ids) ? formData.area_vinculada_ids : []}
                      onChange={(proximos) => {
                        setSelecionouAreasManualmente(true);
                        setFormData((prev) => ({ ...prev, area_vinculada_ids: proximos, area_vinculada_id: proximos[0] || "" }));
                      }}
                      placeholder={t("common.escolher", "Escolher")}
                    />
                  </FL>
                  <B1LinhaAcao rotulo={rotuloSelecionar("areas")} aoTocar={() => selecionarNoMapa("areas")} semIcone testId="ponto-selecionar-pastos" />
                </>
              ) : (
                <div className="space-y-1 lg:col-span-2">
                  <Label className="text-xs">{t("inventory.pastosDoBebedouro", "Pastos do bebedouro *")}</Label>
                  <div className="rounded-[var(--ds-r-campo)] border border-[var(--ds-borda)] p-3 space-y-2">
                    <div className="flex items-center justify-end gap-2 flex-wrap">
                      <Button type="button" variant="outline" size="sm" className="h-7 text-xs" data-testid="ponto-selecionar-pastos" onClick={() => selecionarNoMapa("areas")}>{rotuloSelecionar("areas")}</Button>
                    </div>
                    <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto pr-1">
                      {areasDoSetor.map((area) => {
                        const checked = formData.area_vinculada_ids?.includes(area.id);
                        const nomeArea = area.nome || area.area_vinculada_nome || t("inventory.area2", "ÁREA {{numero}}", { numero: area.numero_area || "" }).trim();
                        return (
                          <label key={area.id} className="flex items-start gap-2 py-1 text-xs cursor-pointer group">
                            <Checkbox checked={checked} onCheckedChange={(value) => toggleAreaVinculada(area.id, Boolean(value))} className="mt-0.5" />
                            <span className="font-medium text-[var(--ds-texto)] group-hover:text-[var(--ds-acento-texto)] transition-colors">{nomeArea}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
              <FL label={t("inventory.tipoDoBebedouro", "Tipo do bebedouro")} required>
                <Select value={formData.tipo_bebedouro} onValueChange={(value) => setFormData((prev) => ({ ...prev, tipo_bebedouro: value }))}>
                  <SelectTrigger className="h-7 text-xs border-0 shadow-none focus:ring-0 bg-transparent"><SelectValue placeholder={t("common.selecione", "Selecione")} /></SelectTrigger>
                  <SelectContent>
                    {TIPOS_BEBEDOURO.map((tipo) => <SelectItem key={tipo.value} value={tipo.value}>{tipo.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </FL>
              <FL label={t("inventory.capacidadeDeAguaLitros", "Capacidade de água (litros)")} required>
                <Input type="number" step="0.01" value={formData.capacidade_agua_litros} onChange={(e) => setFormData((prev) => ({ ...prev, capacidade_agua_litros: e.target.value }))} className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 bg-transparent" />
              </FL>
              <FL label={t("inventory.origemTipoDeAgua", "Origem / tipo de água")}>
                <Select value={formData.origem_agua} onValueChange={(value) => setFormData((prev) => ({ ...prev, origem_agua: value }))}>
                  <SelectTrigger className="h-7 text-xs border-0 shadow-none focus:ring-0 bg-transparent"><SelectValue placeholder={t("common.selecione", "Selecione")} /></SelectTrigger>
                  <SelectContent>
                    {ORIGENS_AGUA.map((origem) => <SelectItem key={origem.value} value={origem.value}>{origem.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </FL>
              <FL label={t("inventory.rotinaDeLimpezaDias", "Rotina de limpeza (dias)")}>
                <Input type="number" value={formData.dias_limpeza_personalizado} onChange={(e) => setFormData((prev) => ({ ...prev, dias_limpeza_personalizado: e.target.value }))} className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 bg-transparent" />
              </FL>
              <FL label={t("inventory.rotinaDeInspecaoDias", "Rotina de inspeção (dias)")}>
                <Input type="number" value={formData.dias_inspecao_personalizado} onChange={(e) => setFormData((prev) => ({ ...prev, dias_inspecao_personalizado: e.target.value }))} className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 bg-transparent" />
              </FL>
            </div>
          </div>
            }

        {ehDeposito &&
            <div className="mk-mapa-form__secao space-y-3 border-t pt-3">
            <div className="text-xs font-semibold text-[var(--ds-texto)]">{t("inventory.depositoDeSuplementacao", "Depósito de Suplementação")}</div>
            <div className="mk-mapa-form__grid grid grid-cols-1 lg:grid-cols-2 gap-3">
              <FL label={t("inventory.setor", "Setor")} required>
                <Select value={formData.setor_id || '__none__'} onValueChange={(value) => setFormData((prev) => ({ ...prev, setor_id: value === '__none__' ? '' : value }))}>
                  <SelectTrigger className="h-7 text-xs border-0 shadow-none focus:ring-0 bg-transparent"><SelectValue placeholder={t("inventory.selecioneOSetor", "Selecione o setor")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{t("common.selecione", "Selecione")}</SelectItem>
                    {setores.map((setor) => <SelectItem key={setor.id} value={setor.id}>{setor.nome}</SelectItem>)}
                  </SelectContent>
                </Select>
              </FL>
              <FL label={t("inventory.limiteDoDepositoKg", "Limite do depósito (kg)")} required>
                <Input type="number" step="0.01" value={formData.capacidade_cocho_kg} onChange={(e) => setFormData((prev) => ({ ...prev, capacidade_cocho_kg: e.target.value }))} className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 bg-transparent" />
              </FL>
              <FL label={t("inventory.estoqueMinimoKg", "Estoque mínimo (kg)")} required>
                <Input type="number" step="0.01" value={formData.estoque_minimo_kg} onChange={(e) => setFormData((prev) => ({ ...prev, estoque_minimo_kg: e.target.value }))} className="h-7 text-xs border-0 shadow-none focus-visible:ring-0 bg-transparent" />
              </FL>
            </div>
          </div>
            }

          </fieldset>
        {registro ? null : (
        <div className="cadastro-b1 flex justify-end gap-1 pt-1 border-t">
          <button type="button" className="tb-btn tb-btn-gray" onClick={onCancel} disabled={progresso.show}>
            <X className="h-4 w-4" aria-hidden />
            {t("common.cancelar", "Cancelar")}
          </button>
          <button type="submit" className="tb-btn tb-btn-green" disabled={progresso.show}>
            <Check className="h-4 w-4" aria-hidden />
            {progresso.show ? t("inventory.salvando", "Salvando...") : onBatchUpdate ? t("inventory.confirmarPontoNoLote", "Confirmar ponto no lote") : item ? t("inventory.salvarAlteracoes", "Salvar alterações") : t("inventory.salvarPonto", "Salvar ponto")}
          </button>
        </div>
        )}
          </form>
        </div>
      </div>

      <Dialog open={progresso.show} onOpenChange={() => {}}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>{t("inventory.salvando", "Salvando...")}</DialogTitle></DialogHeader>
          <div className="space-y-2">
            <p className="text-xs text-[var(--ds-texto-2)]">{progresso.mensagem}</p>
            <Progress value={progresso.total ? progresso.atual / progresso.total * 100 : 0} className="w-full h-1.5" />
          </div>
        </DialogContent>
      </Dialog>
    </>);

}