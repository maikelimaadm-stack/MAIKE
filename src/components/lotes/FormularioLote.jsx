import React, { useEffect, useState, useMemo, useRef } from "react";
import { Button } from "@/components/ui/button";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { useQuery } from "@tanstack/react-query";
import useSetorAreas from "@/hooks/useSetorAreas";
import {
  listarCategoriasManejoAtivas,
  listarFornecedores,
  listarLotesOperacionais,
  normalizarMotivoEntrada,
  MOTIVOS_ENTRADA_CANONICOS,
} from "@/services/loteCadastroService";
import { NOME_LOTE_MAX, validarENormalizarNomeLote } from "@/domain/rebanho/loteOperacional";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { useHojeDaFazenda } from "@/components/lotes/hojeDaFazenda";
import { hojeNoFuso } from "@/lib/diaCivil";
import AutocompleteGenerico from "@/components/financeiro/AutocompleteGenerico";
import CadastroRapidoSetor from "@/components/setores/CadastroRapidoSetor";
import CadastroRapidoCategoriaManejo from "@/components/categorias-manejo/CadastroRapidoCategoriaManejo";
import TopNoticeDialog from "@/components/common/TopNoticeDialog";
import LegacyRecordToolbar from "./LegacyRecordToolbar.jsx";
import LegacyTabs from "./LegacyTabs.jsx";
import Base1PanelTabs from "@/components/cadastro/base1/Base1PanelTabs.jsx";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao.jsx";
import B1Select from "@/components/cadastro/base1/B1Select";
import { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import DynamicFormRenderer from "@/components/dynamic/DynamicFormRenderer";
import { ehLoteDerivadoDeManejo, entradaHistoricaDoLote } from "@/domain/lotes/saldoLote";
import { fornecedoresSelecionaveis } from "@/domain/lotes/fornecedoresDoLote";
import { categoriaOficialDaCategoriaManejo } from "@/domain/lotes/categoriaOficialDerivada";
import IconeLotePreview from "./IconeLotePreview.jsx";
import LayoutConfiguratorDialog from "@/components/dynamic/LayoutConfiguratorDialog";
import { ESTADOS_CORRECAO, camposDaCorrecaoDeEntrada, camposAdministrativosAlterados, errosNumericosDaEntrada, inteiroPositivoDigitado, pesoDigitado } from "@/domain/lotes/correcaoEntrada";
import { contasDaCompra, rotuloDaEntrada, FORMAS_DE_PRECO, DIVISOR_ARROBA_PADRAO } from "@/domain/rebanho/compraDaEntrada";
import { linhaVazia, errosDasLinhas, linhasParaEnvio, linhasParaContas } from "@/domain/lotes/linhasDaEntrada";
import LinhasDaEntrada from "./LinhasDaEntrada.jsx";
import ContasDaCompra from "./ContasDaCompra.jsx";
import { configuracaoDeTelaComNomesNovos } from "@/domain/rebanho/nomesDaEntrada";
import { B1BotaoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { casasDaEmpresa, decimalNoCampo, numeroNaTela, simboloDaEmpresa } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";
export const FORMULARIO_LOTE_ID = "formulario-lote-base1";

const FL = ({ label, required, error, children, dataField, wide = false, compact = false, medium = false }) =>
<div data-field={dataField} className={`grid grid-cols-[190px_minmax(0,1fr)] items-center gap-1 ${wide ? "md:col-span-2" : ""}`}>
    <label className="text-[12px] text-slate-600 text-right leading-none">
      {label}:{required && <span className="text-red-500 ml-0.5">*</span>}
    </label>
    <div className={`${wide ? 'min-h-6' : 'h-6'} ${medium ? 'w-64 max-w-full' : compact ? 'w-44 max-w-full' : 'w-full'} border ${error ? 'border-red-500 bg-red-50' : 'border-slate-300 bg-white'} rounded-[1.5px] focus-within:border-green-500 transition-colors overflow-hidden [&_input]:h-[22px] [&_input]:border-0 [&_input]:rounded-none [&_input]:shadow-none [&_input]:focus-visible:ring-0 [&_button]:h-[22px] [&_button]:border-0 [&_button]:rounded-none [&_button]:shadow-none [&_textarea]:min-h-[48px] [&_textarea]:rounded-none [&_textarea]:border-0 [&_textarea]:shadow-none [&_textarea]:focus-visible:ring-0`}>
      {children}
    </div>
  </div>;


/** `value` é o que se grava; `label`, o que se lê. */
const SISTEMAS = [
  { value: "Cria", get label() { return t("livestock.cria", "Cria"); } },
  { value: "Recria", get label() { return t("livestock.recria", "Recria"); } },
  { value: "Engorda", get label() { return t("livestock.engorda", "Engorda"); } },
  { value: "Ciclo Completo", get label() { return t("livestock.cicloCompleto", "Ciclo Completo"); } },
];

/**
 * Grupos de campos de cada painel (D-PROD-164): cada grupo tem a sua grade, como no design.
 * Campo que a configuração de layout mover para outro lugar entra no último grupo do painel.
 */
const GRUPOS_DO_FORMULARIO = Object.freeze({
  // Etapa 2 (pasto × categoria): ninguém digita nome de lote — o rótulo da entrada é automático (só leitura).
  // Etapa 3C (D-PROD-413): sem a chave "Ativo" — a entrada não tem situação (o saldo é dos grupos no mapa).
  principal: [["rotulo", "numero_entrada", "data_entrada"]],
  geral: [
    ["setor_id", "area_destino_id", "lote_operacional_nome"],
    // D-PROD-196: sem raça e idade, duas linhas cheias — Categoria · Sexo · Sistema / Cabeças · Peso.
    // Entrada nova: categoria, sexo, cabeças e peso vão nas LINHAS (uma por categoria), abaixo dos campos.
    ["categoria_manejo_id", "sexo", "sistema_produtivo", "quantidade_cabecas", "peso_medio_kg"],
  ],
  // Etapa 2: tipo da entrada; na compra, nesta ordem: fornecedor · origem · documentos · preço · despesas · divisor.
  compra: [
    ["tipo", "motivo_ajuste", "motivo_outros"],
    ["fornecedor_id", "cidade_origem", "estado_origem"],
    ["nota_fiscal", "chave_nfe", "numero_gta"],
    ["preco_forma", "preco_valor", "valor_total_compra", "valor_por_cabeca"],
    ["valor_frete", "valor_comissao", "valor_outras_despesas", "divisor_arroba"],
  ],
});
/** D-PROD-196: ids que saíram do cadastro do lote (layout salvo pode ainda citá-los). */
const CAMPOS_REMOVIDOS_DO_LOTE = Object.freeze(["raca_predominante", "idade_media_meses"]);
/** Etapa 2: campos de UMA categoria no cabeçalho; na entrada nova eles vão nas linhas (somem da grade). */
const CAMPOS_DA_LINHA = Object.freeze(["categoria_manejo_id", "sexo", "quantidade_cabecas", "peso_medio_kg"]);
/** Etapa 2: os tipos de entrada que o servidor aceita (nascimento continua sendo manejo). */
const MOTIVOS_ENTRADA = MOTIVOS_ENTRADA_CANONICOS;
/** Etapa 2: rótulos da forma do preço. */
const ROTULOS_FORMA_DE_PRECO = Object.freeze({ get por_cabeca() { return t("livestock.porCabeca", "POR CABEÇA"); }, get por_arroba() { return t("livestock.por", "POR @"); }, get por_kg() { return t("livestock.porKg", "POR KG"); }, get total() { return t("livestock.total2", "TOTAL"); } });
/** Etapa 2: valores da compra digitados como texto (vírgula ou ponto) e enviados como número. */
const CAMPOS_DE_VALOR_DA_COMPRA = Object.freeze(["preco_valor", "valor_frete", "valor_comissao", "valor_outras_despesas", "divisor_arroba"]);
/** Etapa 2: atalho do identificador na chegada (animais em quarentena). */
export const IDENTIFICADOR_QUARENTENA = Object.freeze({ identificador_nome: "QUARENTENA", identificador_sigla: "Q" });
const UPPERCASE_FIELDS = [
"identificador_nome",
"identificador_sigla",
"cidade_origem",
"estado_origem",
"nota_fiscal",
"chave_nfe",
"numero_gta",
"motivo_ajuste",
"motivo_outros",
"observacoes"];

/** Mínimo para entrada em área — alinhado a POST /lotes (P5.1, etapa 2: sem nome) + vínculo de área. */
const REQUIRED_FIELDS = [
"area_destino_id",
"tipo"];
/** Edição: a quantidade (da entrada) continua conferida, como antes. */
const REQUIRED_FIELDS_EDICAO = ["quantidade_cabecas", ...REQUIRED_FIELDS];

const CORES_DISPONIVEIS = [
{ get nome() { return t("common.branco", "Branco"); }, cor: "#f8f9fa" },
{ get nome() { return t("common.cinzaClaro", "Cinza claro"); }, cor: "#d8dee2" },
{ get nome() { return t("common.preto", "Preto"); }, cor: "#2c303e" },
{ get nome() { return t("common.azulEscuro", "Azul escuro"); }, cor: "#0d67ad" },
{ get nome() { return t("common.azulCeleste", "Azul celeste"); }, cor: "#61aad9" },
{ get nome() { return t("common.amarelo", "Amarelo"); }, cor: "#efcb19" },
{ get nome() { return t("common.verdeClaro", "Verde claro"); }, cor: "#92ca25" },
{ get nome() { return t("common.laranja", "Laranja"); }, cor: "#f5a01b" },
{ get nome() { return t("common.roxo", "Roxo"); }, cor: "#966fe1" }];


/** Campos da entrada: só leitura na edição e fora do PATCH do cadastro (D-PROD-85). */
const CAMPOS_DA_ENTRADA_EM_EDICAO = Object.freeze(["setor_id", "area_destino_id", "categoria_manejo_id", "sexo", "peso_medio_kg"]);

const parseSistemasProdutivos = (valor) => {
  if (Array.isArray(valor)) return valor;
  if (!valor) return [];
  return String(valor).
  split(",").
  map((item) => item.trim()).
  filter(Boolean);
};

/**
 * Número gravado → texto do campo, no formato da empresa e sem milhar (o campo é lido como texto digitado: "12.500" do
 * banco, posto cru, viraria 12500). @param {unknown} v
 */
const textoDoNumero = (v) => {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  return Number.isFinite(n) ? decimalNoCampo(n) : String(v);
};

/**
 * Etapa 2: as linhas com que o formulário abre. Entrada nova: uma linha vazia. Duplicar: as linhas da entrada de
 * origem (ou, entrada antiga sem linhas, a categoria que ela tem). Edição: as linhas gravadas (só leitura).
 * @param {any} data
 */
const linhasIniciais = (data) => {
  if (!data) return [linhaVazia()];
  const gravadas = Array.isArray(data.linhas) && data.linhas.length
    ? data.linhas
    : [{
        categoria: data.categoria_entrada ?? data.categoria ?? "",
        sexo: data.sexo ?? "",
        categoria_manejo_id: data.categoria_manejo_entrada_id ?? data.categoria_manejo_id ?? "",
        categoria_manejo_nome: data.categoria_manejo_entrada_nome ?? data.categoria_manejo_nome ?? "",
        cabecas: data.quantidade_entrada ?? data.quantidade_cabecas ?? "",
        peso_medio_kg: data.peso_entrada_kg ?? data.peso_medio_kg ?? "",
        peso_origem_medio_kg: "",
        raca: "",
        idade_media_meses: "",
      }];
  return gravadas.map((l) => ({
    ...linhaVazia(),
    categoria: l.categoria ?? "",
    sexo: l.sexo ?? "",
    categoria_manejo_id: l.categoria_manejo_id ?? "",
    categoria_manejo_nome: l.categoria_manejo_nome ?? "",
    cabecas: textoDoNumero(l.cabecas === 0 ? "" : l.cabecas),
    peso_medio_kg: textoDoNumero(l.peso_medio_kg === 0 ? "" : l.peso_medio_kg),
    peso_origem_medio_kg: textoDoNumero(l.peso_origem_medio_kg),
    raca: l.raca ?? "",
    idade_media_meses: textoDoNumero(l.idade_media_meses),
  }));
};

/** Número digitado (vírgula ou ponto) → número; vazio → null; inválido → NaN. @param {unknown} v */
const valorDigitado = (v) => pesoDigitado(v);

export default function FormularioLote({
  variant = "card",
  visualVariant = "legacy",
  toolbarActions = false,
  readOnly: readOnlyProp = false,
  isSubmitting = false,
  onSubmit,
  onCancel,
  onAttachClick = undefined,
  attachDisabled = false,
  onToggleView = undefined,
  total = 0,
  currentIndex = 0,
  onNew = undefined,
  onFirst = undefined,
  onPrevious = undefined,
  onNext = undefined,
  onLast = undefined,
  onDelete = undefined,
  onDuplicate = undefined,
  onRefresh = undefined,
  filterOpen = false,
  filterActive = false,
  onToggleFilter = undefined,
  onClearFilter = undefined,
  initialData,
  isEditing,
  // R1: elegibilidade da correção da ENTRADA, vinda do servidor
  // ({estado: consultando|elegivel|bloqueado|erro, mensagem?}).
  correcaoEntrada = null,
  // D-PROD-881: os campos criados no MAK Studio. `soMaisCampos`: a entrada já teve movimentação e só eles podem mudar.
  mais = null,
  soMaisCampos = false,
}) {
  const embedded = variant === "embedded";
  const isDuplicating = !!initialData?._isDuplicate;
  const shouldPersistEntrySnapshot = !isEditing || isDuplicating;
  // Registro já gravado: a quantidade só muda por manejo (movimentação, morte,
  // abate…), que deixa rastro. Editar aqui reescreveria o saldo sem histórico.
  // R1: entrada sem nenhum registro depois dela (o SERVIDOR diz) pode ser
  // corrigida — pelo comando de correção, nunca pelo PATCH genérico.
  const corrigindoEntrada = Boolean(isEditing && !isDuplicating && correcaoEntrada?.estado === ESTADOS_CORRECAO.ELEGIVEL);
  const quantidadesSomenteLeitura = !shouldPersistEntrySnapshot && !corrigindoEntrada;
  const [motivoCorrecao, setMotivoCorrecao] = useState("");
  const maisRef = useRef(/** @type {import("@/components/makStudio/maisCampos").ControleDoBloco|null} */ (null));
  const empresaSelecionadaId = useEmpresaSelecionadaId();
  // D-PROD-567: a entrada nova abre em hoje da FAZENDA (fuso da empresa) e não aceita dia futuro, como o servidor.
  const { hoje: hojeDaFazenda, fuso: fusoDaFazenda } = useHojeDaFazenda(empresaSelecionadaId);
  const dataEntradaEditada = useRef(false);
  const padraoDoFusoAplicado = useRef(false);
  const [errors, setErrors] = useState({});
  const [activeTab, setActiveTab] = useState("geral");
  // Só os campos criados mudam: a guia deles abre junto com a edição.
  useEffect(() => { if (soMaisCampos) setActiveTab("mais"); }, [soMaisCampos]);
  const [layoutConfigOpen, setLayoutConfigOpen] = useState(false);
  const [noticeDialog, setNoticeDialog] = useState({ open: false, title: "", description: "" });
  const [formLayoutConfig, setFormLayoutConfig] = useState(() => {
    // Etapa 3D (D-PROD-415): configuração salva antes desta versão cita os ids antigos dos campos.
    return configuracaoDeTelaComNomesNovos(localStorage.getItem("cadastro_lotes_form_layout_config"));
  });
  const [isDirty, setIsDirty] = useState(!isEditing || isDuplicating);
  // + das listas de Setor e Categoria de Manejo: cadastro rápido sem sair do lote (D-PROD-95).
  const [cadastroRapido, setCadastroRapido] = useState(/** @type {null | { tipo: "setor" | "categoria", nome: string }} */ (null));
  const [editMode, setEditMode] = useState(!isEditing || isDuplicating || embedded);
  // Função rápida para garantir que a data de edição vá para o formato AAAA-MM-DD
  const carregarDataEntrada = (data) => {
    if (!data) return hojeDaFazenda;
    if (data.includes("/")) {
      const [dia, mes, ano] = data.split("/");
      return `${ano}-${mes}-${dia}`;
    }
    return data.split("T")[0]; // Remove horas se vier do banco como DateTime
  };

  // Registro já lançado: o formulário mostra a ENTRADA (D-PROD-85). Categoria,
  // sexo e peso atuais mudam pelos manejos do mapa e não aparecem aqui.
  const buildFormData = (data) => data ? {
    ...data,
    // Etapa 3C (D-PROD-413): o cabeçalho não traz mais o saldo (cabeças, sexo, categoria e peso atuais): os campos de
    // uma categoria do formulário mostram a ENTRADA (a primeira linha e o total das linhas).
    quantidade_cabecas: data.quantidade_entrada ?? data.quantidade_cabecas ?? "",
    sexo: (Array.isArray(data.linhas) && data.linhas[0]?.sexo) || data.sexo || "",
    // Sempre (leitura, correção administrativa ou duplicação): a resposta não traz mais `categoria`,
    // `categoria_manejo_id` nem `peso_medio_kg`; sem isto, a correção salvaria a classificação e o peso vazios.
    categoria_manejo_id: data.categoria_manejo_entrada_id ?? data.categoria_manejo_id ?? "",
    categoria: data.categoria_entrada ?? data.categoria ?? "",
    peso_medio_kg: textoDoNumero(data.peso_entrada_kg ?? data.peso_medio_kg),
    sistema_produtivo: parseSistemasProdutivos(data.sistema_produtivo),
    data_entrada: carregarDataEntrada(data.data_entrada),
    // Etapa 2: a compra (texto no campo; vazio = sem valor).
    preco_forma: data.preco_forma ?? "",
    preco_valor: textoDoNumero(data.preco_valor),
    valor_frete: textoDoNumero(data.valor_frete),
    valor_comissao: textoDoNumero(data.valor_comissao),
    valor_outras_despesas: textoDoNumero(data.valor_outras_despesas),
    divisor_arroba: textoDoNumero(data.divisor_arroba ?? (data._isDuplicate ? DIVISOR_ARROBA_PADRAO : "")),
    lote_operacional_nome: data.lote_operacional_nome ?? "",
  } : {
    quantidade_cabecas: "",
    categoria: "",
    categoria_manejo_id: "",
    sexo: "",
    peso_medio_kg: "",
    setor_id: "",
    area_destino_id: "",
    sistema_produtivo: [],
    data_entrada: hojeDaFazenda,
    tipo: "",
    fornecedor_id: "",
    fornecedor_nome: "",
    nota_fiscal: "",
    chave_nfe: "",
    numero_gta: "",
    cidade_origem: "",
    estado_origem: "",
    valor_total_compra: "",
    valor_por_cabeca: "",
    valor_frete: "",
    preco_forma: "",
    preco_valor: "",
    valor_comissao: "",
    valor_outras_despesas: "",
    divisor_arroba: String(DIVISOR_ARROBA_PADRAO),
    motivo_ajuste: "",
    motivo_outros: "",
    observacoes: "",
    identificador_nome: "",
    identificador_sigla: "",
    identificador_cor: "",
    lote_operacional_nome: ""
  };

  const [formData, setFormData] = useState(() => buildFormData(initialData));
  // Etapa 2: as linhas da entrada (uma por categoria). Editáveis só ao lançar (nova ou duplicada).
  const [linhas, setLinhas] = useState(() => linhasIniciais(initialData));
  const [errosLinhas, setErrosLinhas] = useState(/** @type {Array<{ indice: number, campos: string[] }>} */ ([]));
  // Linha que pediu o cadastro rápido de categoria de manejo (null = o campo do cabeçalho).
  const linhaDoCadastroRapidoRef = useRef(/** @type {number|null} */ (null));
  const formRef = useRef(null);

  React.useEffect(() => {
    setFormData(buildFormData(initialData));
    setLinhas(linhasIniciais(initialData));
    setErrosLinhas([]);
    setErrors({});
    setIsDirty(!isEditing || !!initialData?._isDuplicate);
    setEditMode(!isEditing || !!initialData?._isDuplicate);
    setMotivoCorrecao("");
  }, [initialData?.id, initialData?.numero_entrada, initialData?._isDuplicate, isEditing]);

  // Como na suplementação: o padrão da fazenda entra UMA vez, quando o fuso chega, só na entrada nova e se a pessoa
  // não mexeu na data.
  React.useEffect(() => {
    if (!fusoDaFazenda || padraoDoFusoAplicado.current) return;
    padraoDoFusoAplicado.current = true;
    if (initialData || dataEntradaEditada.current) return;
    const hojeFazenda = hojeNoFuso(fusoDaFazenda);
    setFormData((prev) => (prev.data_entrada === hojeFazenda ? prev : { ...prev, data_entrada: hojeFazenda }));
  }, [fusoDaFazenda]);

  const { setores, areas, getAreasBySetor } = useSetorAreas(empresaSelecionadaId);

  const { data: categoriasManejo = [] } = useQuery({
    queryKey: ["categorias-manejo", empresaSelecionadaId],
    queryFn: () => listarCategoriasManejoAtivas(empresaSelecionadaId),
    enabled: !!empresaSelecionadaId
  });

  const { data: fornecedores = [] } = useQuery({
    queryKey: ["fornecedores", empresaSelecionadaId],
    queryFn: () => listarFornecedores(empresaSelecionadaId),
    enabled: !!empresaSelecionadaId
  });
  const { data: lotesOperacionaisEntrada = null } = useQuery({
    queryKey: ["lotes-operacionais", empresaSelecionadaId],
    queryFn: async () => (await listarLotesOperacionais(empresaSelecionadaId)) ?? { empresa_id: empresaSelecionadaId, itens: [] },
    enabled: Boolean(empresaSelecionadaId && shouldPersistEntrySnapshot),
    staleTime: 60 * 1000,
  });
  const sugestoesLotesOperacionais = useMemo(
    () => (Array.isArray(lotesOperacionaisEntrada?.itens) ? lotesOperacionaisEntrada.itens : []),
    [lotesOperacionaisEntrada],
  );
  // D-PROD-146: inativo não entra em vínculo novo; o fornecedor atual do lote segue exibido.
  const fornecedoresOpcoes = useMemo(
    () => fornecedoresSelecionaveis(fornecedores, [initialData?.fornecedor_id, formData.fornecedor_id]),
    [fornecedores, initialData?.fornecedor_id, formData.fornecedor_id]
  );

  React.useEffect(() => {
    const areaSelecionada = areas.find((item) => item.id === formData.area_destino_id);
    if (areaSelecionada && formData.setor_id !== areaSelecionada.setor_id) {
      setFormData((prev) => ({ ...prev, setor_id: areaSelecionada.setor_id || "" }));
    }
  }, [areas, formData.area_destino_id, formData.setor_id]);

  const areasDoSetor = React.useMemo(() => {
    const lista = formData.setor_id ? getAreasBySetor(formData.setor_id) : [];
    return [...lista].sort((a, b) => String(a?.nome || "").localeCompare(String(b?.nome || ""), "pt-BR", { sensitivity: "base" }));
  }, [formData.setor_id, getAreasBySetor]);

  // Etapa 2: linha que chegou só com a categoria de manejo (duplicar entrada antiga) ganha a categoria oficial, o
  // nome e o sexo dela quando a lista de categorias carrega (o que já está preenchido fica).
  React.useEffect(() => {
    if (!categoriasManejo.length) return;
    setLinhas((atuais) => {
      let mudou = false;
      const proximas = atuais.map((l) => {
        const cm = l.categoria_manejo_id ? categoriasManejo.find((c) => c.id === l.categoria_manejo_id) : null;
        if (!cm || (l.categoria && l.categoria_manejo_nome && (l.sexo || !cm.sexo))) return l;
        mudou = true;
        return {
          ...l,
          categoria: l.categoria || categoriaOficialDaCategoriaManejo(cm) || cm.nome || "",
          categoria_manejo_nome: l.categoria_manejo_nome || cm.nome || "",
          sexo: l.sexo || cm.sexo || "",
        };
      });
      return mudou ? proximas : atuais;
    });
  }, [categoriasManejo]);

  const opcoesSexo = useMemo(() => [
  { id: "Macho", nome: t("livestock.macho2", "MACHO") },
  { id: "Fêmea", nome: t("livestock.femea2", "FÊMEA") },
  { id: "Misto", nome: t("livestock.misto", "MISTO") }],
  []);

  const opcoesMotivoEntrada = useMemo(
    () =>
      MOTIVOS_ENTRADA.map((item) => ({ id: item, nome: mostrarGravado(item).toUpperCase() })).sort((a, b) =>
        a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" }),
      ),
    [],
  );

  const opcoesFormaDePreco = useMemo(() => FORMAS_DE_PRECO.map((id) => ({ id, nome: ROTULOS_FORMA_DE_PRECO[id] || id })), []);

  /**
   * Etapa 2: campo de valor da compra (texto com teclado decimal; aceita vírgula). O texto digitado fica no campo e
   * é conferido ao salvar (R3: nunca truncado nem trocado por vazio em silêncio).
   * @param {string} campo @param {string} rotulo
   */
  const campoDeValor = (campo, rotulo) => ({ value }) => (
    <input
      type="text"
      inputMode="decimal"
      aria-label={rotulo}
      aria-invalid={Boolean(/** @type {any} */ (errors)[campo])}
      value={value ?? ""}
      onChange={(e) => handleChange(campo, e.target.value)}
      readOnly={isReadOnly}
      className="h-[22px] w-full text-xs border-0 rounded-none shadow-none outline-none focus-visible:ring-0 bg-transparent px-1 tabular-nums"
    />
  );

  /**
   * D-PROD-555: escolha curta (Sexo, Tipo de entrada, Forma do preço) no seletor do sistema — sem pesquisa até 8
   * opções e com a seta ⌄, como o Sexo das linhas da entrada (antes: lista com "Buscar…" e lupa para 3 opções).
   * @param {string} campo @param {string} rotulo @param {{ id: string, nome: string }[]} opcoes @param {boolean} [travado]
   */
  const campoDeEscolha = (campo, rotulo, opcoes, travado = false) => ({ value }) => (
    <B1Select
      aria-label={rotulo}
      value={value ?? ""}
      disabled={isReadOnly || travado}
      onChange={(e) => handleChange(campo, e.target.value || "")}
      className={B1_FIELD_CTL_CLS}
    >
      <option value="">{t("livestock.selecione", "Selecione...")}</option>
      {opcoes.map((o) => (
        <option key={o.id} value={o.id}>{o.nome}</option>
      ))}
    </B1Select>
  );

  const opcoesCores = useMemo(() => CORES_DISPONIVEIS.map((item) => ({ id: item.cor, nome: item.nome.toUpperCase(), cor: item.cor })), []);

  const useBase1Visual = visualVariant === "base1" || (embedded && toolbarActions);
  const isReadOnly = toolbarActions
    ? readOnlyProp
    : isEditing && !isDuplicating && !editMode;

  React.useEffect(() => {
    if (!toolbarActions) return;
    setEditMode(!readOnlyProp);
  }, [toolbarActions, readOnlyProp]);
  const readOnlyClass = isReadOnly ? "cursor-default" : "";

  const getFieldClassName = (field, baseClass) => {
    return `${baseClass} ${readOnlyClass} ${errors[field] ? "border-red-500 bg-red-50 focus-visible:ring-red-500" : ""}`.trim();
  };

  const isEmptyValue = (value) => {
    if (Array.isArray(value)) return value.length === 0;
    if (typeof value === "string") return value.trim() === "";
    return value === undefined || value === null || value === "";
  };

  const isMotivoEntrada = (motivo) => String(formData.tipo || "").trim().toUpperCase() === motivo;
  const ehCompra = isMotivoEntrada("COMPRA");
  // Etapa 2: linhas editáveis só ao lançar a entrada (nova ou duplicada); gravada, o servidor não edita linhas.
  const linhasEditaveis = shouldPersistEntrySnapshot;

  /** Etapa 2: as contas da compra, na hora (o mesmo código do servidor). */
  const contas = useMemo(() => {
    const valor = (campo) => {
      const v = valorDigitado(formData[campo]);
      return typeof v === "number" && !Number.isNaN(v) ? v : null;
    };
    const linhasDaConta = linhasEditaveis
      ? linhasParaContas(linhas)
      : (Array.isArray(initialData?.linhas) ? initialData.linhas : []);
    return contasDaCompra({
      linhas: linhasDaConta,
      cabecas: linhasDaConta.length ? undefined : Number(initialData?.quantidade_entrada ?? initialData?.quantidade_cabecas) || 0,
      peso_origem_total_kg: linhasEditaveis ? null : initialData?.peso_origem_total_kg ?? null,
      peso_chegada_total_kg: linhasEditaveis ? null : initialData?.peso_chegada_total_kg ?? null,
      preco_forma: formData.preco_forma || null,
      preco_valor: valor("preco_valor"),
      valor_frete: valor("valor_frete"),
      valor_comissao: valor("valor_comissao"),
      valor_outras_despesas: valor("valor_outras_despesas"),
      divisor_arroba: valor("divisor_arroba"),
    });
  }, [formData, linhas, linhasEditaveis, initialData]);

  /** Etapa 2: o rótulo automático da entrada (ninguém digita nome de lote). */
  const rotuloAtual = rotuloDaEntrada({
    ...formData,
    tipo: normalizarMotivoEntrada(formData.tipo) ?? formData.tipo,
  });

  /** @param {Array<Record<string, any>>} proximas */
  const mudarLinhas = (proximas) => {
    if (isReadOnly || !linhasEditaveis) return;
    setIsDirty(true);
    setLinhas(proximas);
    setErrosLinhas([]);
  };

  const aplicarQuarentena = () => {
    if (isReadOnly) return;
    setIsDirty(true);
    setFormData((prev) => ({ ...prev, ...IDENTIFICADOR_QUARENTENA }));
  };

  const handleChange = (field, value) => {
    if (isReadOnly) return;
    if (quantidadesSomenteLeitura && CAMPOS_DA_ENTRADA_EM_EDICAO.includes(field)) return;
    setIsDirty(true);
    if (field === "data_entrada") dataEntradaEditada.current = true;
    const normalizedValue = UPPERCASE_FIELDS.includes(field) && typeof value === "string" ? value.toUpperCase() : value;
    const newData = { ...formData, [field]: normalizedValue };

    if (field === "categoria_manejo_id") {
      const categoria = categoriasManejo.find((item) => item.id === value);
      if (categoria) {
        // MAIKE-CATEGORIA-MANEJO-ENXUGAR: oficial DERIVADA de sexo + faixa de idade (política materna e
        // conferência de sexo do ledger usam o texto oficial); sem faixa derivável, o nome.
        newData.categoria = categoriaOficialDaCategoriaManejo(categoria) || categoria.nome || "";
        if (categoria.sexo) newData.sexo = categoria.sexo;
      }
    }

    if (field === "fornecedor_id") {
      const fornecedor = fornecedores.find((item) => item.id === value);
      if (fornecedor) {
        newData.fornecedor_nome = fornecedor.nome || "";
        if (fornecedor.cidade) newData.cidade_origem = String(fornecedor.cidade).toUpperCase();
        if (fornecedor.estado) newData.estado_origem = String(fornecedor.estado).toUpperCase();
      }
    }

    if (field === "quantidade_cabecas" || field === "valor_total_compra") {
      const quantidade = parseFloat(field === "quantidade_cabecas" ? value : newData.quantidade_cabecas) || 0;
      const valorTotal = parseFloat(field === "valor_total_compra" ? value : newData.valor_total_compra) || 0;
      if (quantidade > 0 && valorTotal > 0) {
        newData.valor_por_cabeca = (valorTotal / quantidade).toFixed(casasDaEmpresa());
      }
    }

    setErrors((prev) => ({ ...prev, [field]: false }));
    setFormData(newData);
  };

  const validateForm = () => {
    const nextErrors = {};

    (linhasEditaveis ? REQUIRED_FIELDS : REQUIRED_FIELDS_EDICAO).forEach((field) => {
      if (isEmptyValue(formData?.[field])) {
        nextErrors[field] = true;
      }
    });

    // R3: número digitado inválido ("100.5", "100abc", "0", "300abc") é ERRO no
    // campo — nunca truncado nem trocado por vazio. O texto digitado fica no campo.
    // Etapa 2: entrada nova confere as LINHAS (cabeças, pesos, idade, categoria) em vez dos campos do cabeçalho.
    const numerosInvalidos = linhasEditaveis ? [] : errosNumericosDaEntrada(formData, { quantidadeEditavel: !quantidadesSomenteLeitura });
    for (const campo of numerosInvalidos) nextErrors[campo] = true;
    // Valores da compra: vazio ou número (com vírgula ou ponto); o divisor da arroba, maior que zero.
    const valoresInvalidos = ehCompra
      ? CAMPOS_DE_VALOR_DA_COMPRA.filter((campo) => {
          const v = valorDigitado(formData?.[campo]);
          return Number.isNaN(v) || (campo === "divisor_arroba" && v !== null && !(v > 0));
        })
      : [];
    for (const campo of valoresInvalidos) nextErrors[campo] = true;
    const linhasComErro = linhasEditaveis ? errosDasLinhas(linhas, { compra: ehCompra }) : [];
    setErrosLinhas(linhasComErro);

    if (isMotivoEntrada("AJUSTE") && isEmptyValue(formData?.motivo_ajuste)) {
      nextErrors.motivo_ajuste = true;
    }

    if (isMotivoEntrada("OUTROS") && isEmptyValue(formData?.motivo_outros)) {
      nextErrors.motivo_outros = true;
    }

    // D-PROD-567: entrada é fato realizado; dia depois de hoje da fazenda o servidor recusa (REBANHO_DATA_FUTURA).
    const dataFutura = (shouldPersistEntrySnapshot || corrigindoEntrada) && !isEmptyValue(formData?.data_entrada)
      && String(formData.data_entrada) > hojeDaFazenda;
    if (dataFutura) nextErrors.data_entrada = true;

    setErrors(nextErrors);

    if (Object.keys(nextErrors).length === 0 && linhasComErro.length === 0) return true;

    if (dataFutura) {
      setNoticeDialog({ open: true, title: t("livestock.dataFutura", "Data futura"), description: t("livestock.aDataDeEntradaNaoPodeSer", "A data de entrada não pode ser depois de hoje na fazenda. Nada foi salvo.") });
      return false;
    }

    // Campo numérico VAZIO é obrigatório não preenchido (aviso "Campos obrigatórios", como no design — D-PROD-164);
    // "Número inválido" só quando há número digitado errado.
    const numerosDigitadosInvalidos = numerosInvalidos.filter((campo) => !isEmptyValue(formData?.[campo]));
    const linhaComNumeroErrado = linhasComErro.some(({ indice, campos }) =>
      campos.some((campo) => campo !== "categoria_manejo_id" && !isEmptyValue(linhas[indice]?.[campo])));
    setNoticeDialog(
      numerosDigitadosInvalidos.length || valoresInvalidos.length || linhaComNumeroErrado
        ? { open: true, title: t("livestock.numeroInvalido", "Número inválido"), description: t("livestock.cabecasDevemSerUmNumeroInteiroPositivo", "Cabeças devem ser um número inteiro positivo (sem casas decimais); pesos, valores e idade, números válidos. Nada foi salvo.") }
        : { open: true, title: t("livestock.camposObrigatorios", "Campos obrigatórios"), description: t("livestock.preenchaOsCamposObrigatoriosAntesDeSalvar", "Preencha os campos obrigatórios antes de salvar a entrada de animais (em cada linha: categoria de manejo e cabeças).") }
    );
    const firstField = Object.keys(nextErrors)[0] ?? `linhas.${linhasComErro[0]?.indice ?? 0}`;
    const element = document.querySelector(`[data-field="${firstField}"]`);
    if (typeof element?.scrollIntoView === "function") element.scrollIntoView({ behavior: "smooth", block: "center" });
    element?.focus?.();
    return false;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isReadOnly && !soMaisCampos) return;
    // O que falta nos campos criados já fica vermelho lá, e a guia deles abre.
    const doStudio = maisRef.current ? maisRef.current.conferir() : {};
    if (!soMaisCampos && !validateForm()) return;
    if (!doStudio) {
      setNoticeDialog({ open: true, title: t("studio.maisCampos", "Mais campos"), description: t("livestock.confiraOsCamposDeMaisCampos", "Confira os campos marcados em Mais campos.") });
      return;
    }
    if (soMaisCampos) {
      onSubmit({ __camposCriados: doStudio });
      return;
    }

    const area = areas.find((item) => item.id === formData.area_destino_id);
    const categoriaManejo = categoriasManejo.find((item) => item.id === formData.categoria_manejo_id);
    // Já validados (R3): inteiro positivo e peso decimal; peso vazio segue a política (0 = não informado).
    const quantidadeDigitada = inteiroPositivoDigitado(formData.quantidade_cabecas);
    const quantidade = Number.isNaN(quantidadeDigitada) ? 0 : quantidadeDigitada;
    const peso = pesoDigitado(formData.peso_medio_kg) ?? 0;

    const motivoEntrada =
      normalizarMotivoEntrada(formData.tipo) ?? formData.tipo;

    /** @type {Record<string, any>} */
    const dataToSave = {
      ...formData,
      tipo: motivoEntrada,
      campos_personalizados: initialData?.campos_personalizados || {},
      sistema_produtivo: parseSistemasProdutivos(formData.sistema_produtivo).join(", "),
      data_entrada: formData.data_entrada ? `${formData.data_entrada}T12:00:00` : null,
      setor_nome: area?.setor_nome || "",
      area_destino_nome: area?.nome || "",
      area_atual_id: formData.area_destino_id,
      area_atual_nome: area?.nome || "",
      categoria_manejo_nome: categoriaManejo?.nome || "",
      origem: formData.tipo?.toUpperCase() || "",
      observacoes: formData.observacoes?.toUpperCase() || "",
      quantidade_cabecas: quantidade,
      quantidade_entrada: quantidade,
      identificador_nome: formData.identificador_nome?.toUpperCase() || "",
      identificador_sigla: formData.identificador_sigla?.toUpperCase() || "",
      identificador_cor: formData.identificador_cor || "",
      peso_medio_kg: peso,
      peso_entrada_kg: peso,
      valor_total_compra: parseFloat(formData.valor_total_compra) || 0,
      valor_por_cabeca: parseFloat(formData.valor_por_cabeca) || 0,
      valor_frete: valorDigitado(formData.valor_frete) || 0,
      categoria_entrada: formData.categoria || "",
      categoria_manejo_entrada_id: formData.categoria_manejo_id || "",
      categoria_manejo_entrada_nome: categoriaManejo?.nome || ""
    };
    // Etapa 2: ninguém digita nome de lote (o rótulo é automático); o que o servidor calcula não volta.
    for (const campo of ["nome", "rotulo", "contas", "linhas", "extras", "extras_versao"]) delete dataToSave[campo];
    if (doStudio.extras) dataToSave.__camposCriados = doStudio;

    // Etapa 2: a compra — forma e valor do preço, despesas e divisor da arroba, como número (vazio = null).
    if (ehCompra) {
      dataToSave.preco_forma = FORMAS_DE_PRECO.includes(formData.preco_forma) ? formData.preco_forma : null;
      for (const campo of CAMPOS_DE_VALOR_DA_COMPRA) {
        const v = valorDigitado(formData[campo]);
        dataToSave[campo] = typeof v === "number" && !Number.isNaN(v) ? v : null;
      }
      if (dataToSave.divisor_arroba === null && shouldPersistEntrySnapshot) dataToSave.divisor_arroba = DIVISOR_ARROBA_PADRAO;
      // O servidor refaz o total pela forma do preço; aqui vai o mesmo número (a cópia do aparelho mostra certo).
      if (contas.preco_total !== null) {
        dataToSave.valor_total_compra = contas.preco_total;
        dataToSave.valor_por_cabeca = contas.preco_por_cabeca ?? 0;
      }
    } else {
      for (const campo of ["preco_forma", "preco_valor", "valor_comissao", "valor_outras_despesas", "divisor_arroba"]) {
        if (shouldPersistEntrySnapshot || isEmptyValue(initialData?.[campo])) delete dataToSave[campo];
        else dataToSave[campo] = null;
      }
    }

    if (shouldPersistEntrySnapshot) {
      const loteDigitado = typeof formData.lote_operacional_nome === "string" ? formData.lote_operacional_nome.trim() : "";
      if (loteDigitado) {
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          setErrors((prev) => ({ ...prev, lote_operacional_nome: true }));
          setNoticeDialog({
            open: true,
            title: t("common.semInternet", "Sem internet"),
            description: t("livestock.paraInformarUmLoteOperacionalNaEntrada", "Para informar um lote operacional na entrada, conecte-se ao servidor (ou deixe o lote em branco para registrar como Sem lote offline)."),
          });
          return;
        }
        const valLote = validarENormalizarNomeLote(loteDigitado);
        if (!valLote.ok) {
          setErrors((prev) => ({ ...prev, lote_operacional_nome: true }));
          setNoticeDialog({ open: true, title: t("livestock.loteOperacionalInvalido", "Lote operacional inválido"), description: valLote.mensagem || t("livestock.verifiqueONomeDoLoteInformado", "Verifique o nome do lote informado.") });
          return;
        }
        dataToSave.lote_operacional_nome = valLote.nome;
      } else {
        delete dataToSave.lote_operacional_nome;
        delete dataToSave.lote_operacional_id;
      }
      // Etapa 2: os animais vão nas LINHAS (uma por categoria). As colunas de uma categoria do cabeçalho levam a
      // primeira linha e o total (o servidor as tira das linhas; aqui é só a cópia do aparelho).
      const enviadas = linhasParaEnvio(linhas, {
        compra: ehCompra,
        sistemaProdutivo: dataToSave.sistema_produtivo,
        categoriasManejo,
      });
      const total = enviadas.reduce((t, l) => t + l.cabecas, 0);
      const comPeso = enviadas.every((l) => l.peso_medio_kg !== null);
      const pesoMedio = comPeso && total > 0
        ? Math.round((enviadas.reduce((t, l) => t + Number(l.peso_medio_kg) * l.cabecas, 0) / total) * 10000) / 10000
        : null;
      const [primeira] = enviadas;
      Object.assign(dataToSave, {
        linhas: enviadas,
        quantidade_cabecas: total,
        quantidade_entrada: total,
        categoria: primeira?.categoria || "",
        categoria_entrada: primeira?.categoria || "",
        categoria_manejo_id: primeira?.categoria_manejo_id || "",
        categoria_manejo_entrada_id: primeira?.categoria_manejo_id || "",
        categoria_manejo_nome: primeira?.categoria_manejo_nome || "",
        categoria_manejo_entrada_nome: primeira?.categoria_manejo_nome || "",
        sexo: primeira?.sexo || "",
        peso_medio_kg: pesoMedio,
        peso_entrada_kg: pesoMedio,
      });
    }

    // D-PROD-881: mudou só um campo criado, vai só ele. A entrada não é corrigida, então não há motivo a pedir.
    if (!shouldPersistEntrySnapshot && doStudio.extras) {
      const outros = { ...camposAdministrativosAlterados(initialData, dataToSave, formData), ...(corrigindoEntrada ? camposDaCorrecaoDeEntrada(initialData, formData) : {}) };
      if (!Object.keys(outros).length) {
        onSubmit({ __camposCriados: doStudio });
        return;
      }
    }

    if (!shouldPersistEntrySnapshot && corrigindoEntrada) {
      // R1-R2: UM salvamento = UM comando. Tudo o que mudou no lançamento da
      // entrada (operacionais E administrativos) vai junto, numa transação.
      const campos = { ...camposAdministrativosAlterados(initialData, dataToSave, formData), ...camposDaCorrecaoDeEntrada(initialData, formData) };
      if (Object.keys(campos).length) {
        if (!motivoCorrecao.trim()) {
          setErrors((prev) => ({ ...prev, motivo_correcao: true }));
          setNoticeDialog({ open: true, title: t("livestock.motivoDaCorrecao", "Motivo da correção"), description: t("livestock.informeOMotivoDaCorrecaoDaEntrada", "Informe o motivo da correção da entrada antes de salvar.") });
          return;
        }
        dataToSave.__correcaoEntrada = { campos, motivo: motivoCorrecao.trim() };
      }
    }

    if (!shouldPersistEntrySnapshot) {
      // A data da entrada também é da entrada: só muda pela correção (R1).
      delete dataToSave.data_entrada;
      // Edição não regrava quantidade (saldo muda só por manejo; entrada é
      // imutável no servidor), não troca a origem de lote gerado por manejo e
      // NUNCA move o lote: a área de entrada é registro histórico; a área atual
      // (posição física) só muda por manejo no mapa, que deixa movimentação.
      // "Saldo igual e mesma área" não prova que o lote nunca saiu (pode ter
      // saído e voltado), então não há exceção.
      delete dataToSave.quantidade_cabecas;
      delete dataToSave.quantidade_entrada;
      if (ehLoteDerivadoDeManejo(initialData)) delete dataToSave.origem;
      delete dataToSave.area_atual_id;
      delete dataToSave.area_atual_nome;
      // Setor e área de entrada: retrato histórico. Não depender do filtro do
      // port nativo (que hoje descarta area_destino_id, mas aceita setor_id).
      delete dataToSave.setor_id;
      delete dataToSave.setor_nome;
      delete dataToSave.area_destino_id;
      delete dataToSave.area_destino_nome;
      delete dataToSave.lote_operacional_id;
      delete dataToSave.lote_operacional_nome;
      // Categoria, sexo e peso exibidos são os da entrada: reenviá-los
      // desfaria mudança de categoria e pesagem feitas no mapa.
      for (const campo of [
        "categoria", "categoria_manejo_id", "categoria_manejo_nome", "sexo", "peso_medio_kg",
        "categoria_entrada", "categoria_manejo_entrada_id", "categoria_manejo_entrada_nome", "peso_entrada_kg",
      ]) {
        delete dataToSave[campo];
      }
    }


    onSubmit(dataToSave);
  };

  const basePanels = [
  { id: "principal", label: t("livestock.principal", "Principal") },
  { id: "geral", label: t("livestock.geral", "Geral") },
  { id: "compra", label: t("livestock.motivo", "Motivo") },
  { id: "identificacao", label: t("livestock.identificacao", "Identificação") },
  { id: "observacoes", label: t("common.observacoes", "Observações") }];


  const dynamicFields = useMemo(() => [
  // Etapa 2 (pasto × categoria): ninguém digita nome de lote — o rótulo da entrada é automático e só de leitura.
  { id: "rotulo", name: "rotulo", span: 12, spanLg: 5, label: t("livestock.entrada", "Entrada"), type: "text", readOnly: true, wide: true, getValue: () => rotuloAtual, render: () => <Input value={rotuloAtual} readOnly aria-label={t("livestock.rotuloDaEntradaAutomatico", "Rótulo da entrada (automático)")} title={t("livestock.rotuloAutomaticoTipoFornecedorOuCidadeUf", "Rótulo automático: tipo · fornecedor ou cidade/UF · data")} data-testid="rotulo-da-entrada" className="h-[22px] text-xs border-0 rounded-none shadow-none focus-visible:ring-0 bg-transparent px-1" /> },
  { id: "numero_entrada", name: "numero_entrada", span: 4, spanLg: 2, label: t("livestock.nDaEntrada", "Nº da entrada"), type: "text", compact: true, readOnly: true, getValue: (v) => v.numero_entrada || (isReadOnly ? "" : t("inventory.automatico", "Automático")), render: () => <Input value={formData.numero_entrada || (isReadOnly ? "" : t("inventory.automatico", "Automático"))} readOnly className="h-[22px] text-xs text-left border-0 rounded-none shadow-none focus-visible:ring-0 bg-transparent px-1" /> },
  { id: "data_entrada", name: "data_entrada", span: 4, spanLg: 3, label: t("livestock.dataDeEntrada2", "Data de Entrada"), type: "date", required: true, compact: true, errorKey: "data_entrada", max: hojeDaFazenda },
  // Em edição, setor e área de entrada são registro histórico: trocar o setor
  // apagaria a área de entrada (só leitura) e travaria o salvar.
  { id: "setor_id", name: "setor_id", span: 6, spanLg: 6, label: t("livestock.setor", "Setor"), type: "autocomplete", required: true, readOnly: quantidadesSomenteLeitura, errorKey: "setor_id", options: setores, placeholder: t("livestock.buscarSetor", "Buscar setor..."), displayField: "nome", searchFields: ["nome", "numero_setor"], render: ({ value }) => <AutocompleteGenerico items={setores} value={value} disabled={quantidadesSomenteLeitura} readOnly={quantidadesSomenteLeitura || isReadOnly} onChange={(nextValue) => {if (isReadOnly || quantidadesSomenteLeitura) return;setIsDirty(true);setFormData((prev) => ({ ...prev, setor_id: nextValue || "", area_destino_id: "" }));setErrors((prev) => ({ ...prev, setor_id: false, area_destino_id: false }));}} onCreateNew={quantidadesSomenteLeitura || isReadOnly ? undefined : (nome) => setCadastroRapido({ tipo: "setor", nome })} createNewLabel={t("livestock.novoSetor", "Novo setor")} placeholder={t("livestock.buscarSetor", "Buscar setor...")} displayField="nome" searchFields={["nome", "numero_setor"]} className="w-full" inputClassName="border-0 shadow-none focus-visible:ring-0 bg-transparent h-[22px] text-xs px-1" /> },
  // Em edição, a área de entrada é registro histórico (o servidor não a aceita
  // em PATCH); a posição física muda só por manejo no mapa.
  { id: "area_destino_id", name: "area_destino_id", span: 6, spanLg: 6, label: t("livestock.areaDeEntrada", "Área de Entrada"), type: "autocomplete", required: true, readOnly: quantidadesSomenteLeitura, errorKey: "area_destino_id", options: areasDoSetor, placeholder: formData.setor_id ? t("livestock.buscarArea", "Buscar área...") : t("livestock.selecioneOSetorPrimeiro", "Selecione o setor primeiro"), displayField: "nome", searchFields: ["nome", "numero_area"] },
  {
    id: "lote_operacional_nome",
    name: "lote_operacional_nome",
    span: 12,
    spanLg: 6,
    label: t("livestock.loteOperacional", "Lote operacional"),
    type: "text",
    readOnly: !shouldPersistEntrySnapshot,
    errorKey: "lote_operacional_nome",
    render: ({ value }) => (
      <>
        <input
          type="text"
          list="entrada-lotes-operacionais-lista"
          maxLength={NOME_LOTE_MAX}
          aria-label={t("livestock.loteOperacional", "Lote operacional")}
          placeholder={shouldPersistEntrySnapshot ? t("livestock.opcionalVazioSemLote", "Opcional (vazio = Sem lote)") : t("livestock.semLote", "Sem lote")}
          value={value ?? ""}
          onChange={(e) => handleChange("lote_operacional_nome", e.target.value)}
          readOnly={isReadOnly || !shouldPersistEntrySnapshot}
          className="h-[22px] w-full text-xs border-0 rounded-none shadow-none outline-none focus-visible:ring-0 bg-transparent px-1"
        />
        <datalist id="entrada-lotes-operacionais-lista">
          {sugestoesLotesOperacionais.map((l) => (
            <option key={l.id} value={l.nome} />
          ))}
        </datalist>
      </>
    ),
  },
  quantidadesSomenteLeitura
    ? {
        id: "quantidade_cabecas",
        name: "quantidade_cabecas",
        span: 4,
        spanLg: 6,
        label: t("livestock.cabecas", "Cabeças"),
        type: "text",
        readOnly: true,
        render: () => (
          <div className="mg-input flex h-full w-full min-w-0 items-end bg-transparent tabular-nums" data-testid="lote-quantidades">
            <span className="truncate" title={t("livestock.cabecasLancadasNaEntradaMovimentacoesESaidas", "Cabeças lançadas na entrada. Movimentações e saídas do mapa não mudam este número.")}>
              {tn("livestock.qtdEntrada", "Qtd. entrada: {{valor}}", { valor: ehLoteDerivadoDeManejo(initialData) ? t("livestock.geradoPorManejoNaoEEntrada", "— (gerado por manejo, não é entrada)") : numeroNaTela(entradaHistoricaDoLote(initialData)) })}
            </span>
          </div>
        ),
      }
    // R3: texto com teclado numérico — o que foi digitado fica no campo e é
    // validado (inteiro positivo), nunca truncado nem trocado por vazio.
    : { id: "quantidade_cabecas", name: "quantidade_cabecas", span: 4, spanLg: 6, label: t("livestock.qtdCabecasEntrada", "Qtd. Cabeças (entrada)"), type: "number", required: true, compact: true, errorKey: "quantidade_cabecas", totalizable: true, render: ({ value }) => <input type="text" inputMode="numeric" aria-label={t("livestock.qtdCabecasEntrada", "Qtd. Cabeças (entrada)")} aria-invalid={Boolean(/** @type {any} */ (errors).quantidade_cabecas)} value={value ?? ""} onChange={(e) => handleChange("quantidade_cabecas", e.target.value)} readOnly={isReadOnly} className="h-[22px] w-full text-xs border-0 rounded-none shadow-none outline-none focus-visible:ring-0 bg-transparent px-1 tabular-nums" /> },
  { id: "categoria_manejo_id", name: "categoria_manejo_id", dica: useBase1Visual ? <IconeLotePreview categoria={categoriasManejo.find((item) => item.id === formData.categoria_manejo_id) ?? null} /> : undefined, span: 12, spanLg: 6, label: t("livestock.categoriaDeManejo2", "Categoria de Manejo"), type: "autocomplete", required: true, readOnly: quantidadesSomenteLeitura, errorKey: "categoria_manejo_id", options: categoriasManejo, placeholder: t("livestock.buscarCategoria", "Buscar categoria..."), displayField: "nome", searchFields: ["nome", "sigla", "sexo", "especie"], render: ({ value }) => <AutocompleteGenerico items={categoriasManejo} value={value} disabled={quantidadesSomenteLeitura} readOnly={quantidadesSomenteLeitura || isReadOnly} onChange={(nextValue) => handleChange("categoria_manejo_id", nextValue)} onCreateNew={quantidadesSomenteLeitura || isReadOnly ? undefined : (nome) => setCadastroRapido({ tipo: "categoria", nome })} createNewLabel={t("livestock.novaCategoriaDeManejo", "Nova categoria de manejo")} placeholder={t("livestock.buscarCategoria", "Buscar categoria...")} displayField="nome" searchFields={["nome", "sigla", "sexo", "especie"]} className="w-full" inputClassName="border-0 shadow-none focus-visible:ring-0 bg-transparent h-[22px] text-xs px-1" renderItem={(item) => <div className="text-xs font-medium text-[var(--ds-texto)]">{(item.nome || "").toUpperCase()}</div>} /> },
  { id: "sexo", name: "sexo", span: 6, spanLg: 3, label: t("livestock.sexo", "Sexo"), type: "autocomplete", required: true, readOnly: quantidadesSomenteLeitura, errorKey: "sexo", options: opcoesSexo, placeholder: t("livestock.buscarSexo", "Buscar sexo..."), displayField: "nome", searchFields: ["nome"], render: campoDeEscolha("sexo", t("livestock.sexo", "Sexo"), opcoesSexo, quantidadesSomenteLeitura) },
  { id: "peso_medio_kg", name: "peso_medio_kg", span: 8, spanLg: 6, label: quantidadesSomenteLeitura ? t("livestock.pesoMedioNaEntradaKg", "Peso Médio na Entrada (kg)") : t("livestock.pesoMedioKg2", "Peso Médio (kg)"), type: "number", required: true, readOnly: quantidadesSomenteLeitura, compact: true, errorKey: "peso_medio_kg", totalizable: true , render: ({ value }) => <input type="text" inputMode="decimal" aria-label={t("livestock.pesoMedioKg2", "Peso Médio (kg)")} aria-invalid={Boolean(/** @type {any} */ (errors).peso_medio_kg)} value={value ?? ""} onChange={(e) => handleChange("peso_medio_kg", e.target.value)} readOnly={isReadOnly || quantidadesSomenteLeitura} className="h-[22px] w-full text-xs border-0 rounded-none shadow-none outline-none focus-visible:ring-0 bg-transparent px-1 tabular-nums" /> },
  { id: "sistema_produtivo", name: "sistema_produtivo", span: 6, spanLg: 3, label: t("livestock.sistemaProdutivo2", "Sistema Produtivo"), type: "multiselect", required: true, errorKey: "sistema_produtivo", render: () => <B1MultiSelecao rotulo={t("livestock.sistemaProdutivo2", "Sistema Produtivo")} placeholder={t("livestock.selecione", "Selecione...")} opcoes={SISTEMAS} valor={parseSistemasProdutivos(formData.sistema_produtivo)} onChange={(proximos) => handleChange("sistema_produtivo", proximos)} disabled={isReadOnly} /> },
  { id: "tipo", name: "tipo", span: 6, spanLg: 4, label: t("livestock.tipoDeEntrada", "Tipo de entrada"), type: "select", optionsMode: "native", options: opcoesMotivoEntrada, placeholder: t("livestock.buscarMotivo", "Buscar motivo..."), displayField: "nome", searchFields: ["nome"], render: campoDeEscolha("tipo", t("livestock.tipoDeEntrada", "Tipo de entrada"), opcoesMotivoEntrada) },
  { id: "fornecedor_id", name: "fornecedor_id", span: 6, spanLg: 8, label: t("livestock.fornecedor", "Fornecedor"), type: "autocomplete", required: isMotivoEntrada("COMPRA"), errorKey: "fornecedor_id", options: fornecedoresOpcoes, placeholder: t("livestock.buscarFornecedor", "Buscar fornecedor..."), displayField: "nome", searchFields: ["nome", "cpf", "cnpj", "cidade", "estado"], defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "COMPRA" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "COMPRA" },
  { id: "cidade_origem", name: "cidade_origem", span: 8, spanLg: 4, label: t("livestock.cidadeOrigem", "Cidade Origem"), type: "text", required: isMotivoEntrada("COMPRA"), errorKey: "cidade_origem", uppercase: true, defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "COMPRA" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "COMPRA" },
  { id: "estado_origem", name: "estado_origem", span: 4, spanLg: 2, label: t("livestock.estadoOrigem", "Estado Origem"), type: "text", required: isMotivoEntrada("COMPRA"), errorKey: "estado_origem", uppercase: true, defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "COMPRA" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "COMPRA" },
  { id: "nota_fiscal", name: "nota_fiscal", span: 6, spanLg: 3, label: t("livestock.notaFiscal", "Nota Fiscal"), type: "text", required: false, compact: true, errorKey: "nota_fiscal", uppercase: true, defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "COMPRA" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "COMPRA" },
  { id: "chave_nfe", name: "chave_nfe", span: 12, spanLg: 12, label: t("livestock.chaveNfE", "Chave NF-e"), type: "text", required: false, errorKey: "chave_nfe", uppercase: true, defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "COMPRA" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "COMPRA" },
  { id: "numero_gta", name: "numero_gta", span: 6, spanLg: 3, label: t("livestock.nGta", "Nº GTA"), type: "text", required: false, compact: true, errorKey: "numero_gta", uppercase: true, dica: (values) => (String(values.tipo || "").trim().toUpperCase() === "COMPRA" && !String(values.numero_gta || "").trim() ? <span role="note" data-testid="aviso-sem-gta" className="text-[var(--ds-t-mini)] text-[var(--ds-aviso-texto)]">{t("livestock.semGtaConfiraAGuiaDeTransito", "Sem GTA: confira a guia de trânsito dos animais.")}</span> : undefined), defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "COMPRA" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "COMPRA" },
  { id: "valor_total_compra", name: "valor_total_compra", span: 4, spanLg: 3, label: t("livestock.valorTotal", "Valor Total ({{valor}})", { valor: simboloDaEmpresa() }), type: "number", readOnly: true, compact: true, errorKey: "valor_total_compra", totalizable: true, getValue: (v) => (contas.preco_total ?? v.valor_total_compra ?? ""), defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "COMPRA" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "COMPRA" },
  { id: "valor_por_cabeca", name: "valor_por_cabeca", span: 4, spanLg: 3, label: t("livestock.valorPCabeca", "Valor p/ Cabeça ({{valor}})", { valor: simboloDaEmpresa() }), type: "number", compact: true, errorKey: "valor_por_cabeca", readOnly: true, totalizable: true, getValue: (v) => (contas.preco_por_cabeca ?? v.valor_por_cabeca ?? ""), defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "COMPRA" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "COMPRA" },
  { id: "valor_frete", name: "valor_frete", span: 4, spanLg: 3, label: t("livestock.frete", "Frete ({{valor}})", { valor: simboloDaEmpresa() }), type: "number", compact: true, errorKey: "valor_frete", totalizable: true, render: campoDeValor("valor_frete", t("livestock.frete", "Frete ({{valor}})", { valor: simboloDaEmpresa() })), defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "COMPRA" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "COMPRA" },
  // Etapa 2: o preço em UMA forma (por cabeça, por @, por kg ou total) + o valor; as despesas e o divisor da arroba.
  { id: "preco_forma", name: "preco_forma", span: 6, spanLg: 3, label: t("livestock.formaDoPreco", "Forma do preço"), type: "select", optionsMode: "native", options: opcoesFormaDePreco, placeholder: t("livestock.formaDoPreco2", "Forma do preço..."), displayField: "nome", searchFields: ["nome"], render: campoDeEscolha("preco_forma", t("livestock.formaDoPreco", "Forma do preço"), opcoesFormaDePreco), defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "COMPRA" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "COMPRA" },
  { id: "preco_valor", name: "preco_valor", span: 6, spanLg: 3, label: t("livestock.valorDoPreco", "Valor do preço ({{valor}})", { valor: simboloDaEmpresa() }), type: "number", compact: true, errorKey: "preco_valor", render: campoDeValor("preco_valor", t("livestock.valorDoPreco", "Valor do preço ({{valor}})", { valor: simboloDaEmpresa() })), defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "COMPRA" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "COMPRA" },
  { id: "valor_comissao", name: "valor_comissao", span: 4, spanLg: 3, label: t("livestock.comissao", "Comissão ({{valor}})", { valor: simboloDaEmpresa() }), type: "number", compact: true, errorKey: "valor_comissao", render: campoDeValor("valor_comissao", t("livestock.comissao", "Comissão ({{valor}})", { valor: simboloDaEmpresa() })), defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "COMPRA" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "COMPRA" },
  { id: "valor_outras_despesas", name: "valor_outras_despesas", span: 4, spanLg: 3, label: t("livestock.outrasDespesas", "Outras despesas ({{valor}})", { valor: simboloDaEmpresa() }), type: "number", compact: true, errorKey: "valor_outras_despesas", render: campoDeValor("valor_outras_despesas", t("livestock.outrasDespesas", "Outras despesas ({{valor}})", { valor: simboloDaEmpresa() })), defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "COMPRA" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "COMPRA" },
  { id: "divisor_arroba", name: "divisor_arroba", span: 4, spanLg: 3, label: t("livestock.divisorDaKg", "Divisor da @ (kg)"), type: "number", compact: true, errorKey: "divisor_arroba", render: campoDeValor("divisor_arroba", t("livestock.divisorDaKg", "Divisor da @ (kg)")), defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "COMPRA" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "COMPRA" },
  { id: "motivo_ajuste", name: "motivo_ajuste", span: 12, spanLg: 12, label: t("livestock.motivoDoAjuste", "Motivo do Ajuste"), type: "textarea", required: isMotivoEntrada("AJUSTE"), wide: true, errorKey: "motivo_ajuste", defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "AJUSTE" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "AJUSTE" },
  { id: "motivo_outros", name: "motivo_outros", span: 12, spanLg: 12, label: t("livestock.motivo", "Motivo"), type: "textarea", required: isMotivoEntrada("OUTROS"), wide: true, errorKey: "motivo_outros", defaultVisibilityRule: { sourceFieldId: "tipo", sourceFieldName: "tipo", value: "OUTROS" }, showWhen: (values) => String(values.tipo || "").trim().toUpperCase() === "OUTROS" },
  { id: "identificador_nome", name: "identificador_nome", span: 12, spanLg: 6, label: t("livestock.identificadorNome2", "Identificador (Nome)"), type: "text", uppercase: true, placeholder: t("livestock.exConfinamento", "Ex.: Confinamento") },
  { id: "identificador_sigla", name: "identificador_sigla", span: 6, spanLg: 3, label: t("livestock.identificadorSigla2", "Identificador (Sigla)"), type: "text", uppercase: true, placeholder: t("livestock.exCf", "Ex.: CF") },
  { id: "identificador_cor", name: "identificador_cor", span: 6, spanLg: 3, label: t("livestock.identificadorCor2", "Identificador (Cor)"), type: "autocomplete", options: opcoesCores, placeholder: t("livestock.buscarCor", "Buscar cor..."), displayField: "nome", searchFields: ["nome"], render: ({ value }) => <AutocompleteGenerico items={opcoesCores} value={value} onChange={(nextValue) => handleChange("identificador_cor", nextValue)} placeholder={t("livestock.buscarCor", "Buscar cor...")} displayField="nome" searchFields={["nome"]} className="w-full" inputClassName="border-0 shadow-none focus-visible:ring-0 bg-transparent h-[22px] text-xs px-1" renderItem={(item) => <div className="flex items-center gap-2 text-xs font-medium text-[var(--ds-texto)]"><span className="w-3 h-3 rounded-full border border-[var(--ds-borda)]" style={{ backgroundColor: item.cor }} />{item.nome}</div>} /> },
  { id: "observacoes", name: "observacoes", span: 12, spanLg: 12, label: t("common.observacoes", "Observações"), type: "textarea", wide: true, uppercase: true, placeholder: t("livestock.observacoesGerais", "Observações gerais...") }],
  [setores, areasDoSetor, categoriasManejo, opcoesSexo, fornecedoresOpcoes, opcoesMotivoEntrada, opcoesFormaDePreco, opcoesCores, formData, errors, isReadOnly, quantidadesSomenteLeitura, initialData, useBase1Visual, rotuloAtual, contas, shouldPersistEntrySnapshot, sugestoesLotesOperacionais, hojeDaFazenda]);

  const defaultLayout = {
    // Ordem e larguras do design (D-PROD-164): Entrada (rótulo automático) · Nº · Data numa linha só.
    principal: ["rotulo", "numero_entrada", "data_entrada"],
    geral: ["setor_id", "area_destino_id", "lote_operacional_nome", "categoria_manejo_id", "sexo", "sistema_produtivo", "quantidade_cabecas", "peso_medio_kg"],
    // Etapa 2: tipo · fornecedor · cidade/UF · NF, chave, GTA · forma e valor do preço · frete, comissão, outras · divisor.
    compra: ["tipo", "motivo_ajuste", "motivo_outros", "fornecedor_id", "cidade_origem", "estado_origem", "nota_fiscal", "chave_nfe", "numero_gta", "preco_forma", "preco_valor", "valor_frete", "valor_comissao", "valor_outras_despesas", "divisor_arroba"],
    identificacao: ["identificador_nome", "identificador_sigla", "identificador_cor"],
    observacoes: ["observacoes"]
  };

  const activeLayoutConfig = (() => {
    const source = formLayoutConfig || { panels: basePanels, layout: defaultLayout, hiddenFieldIds: [], lockedFieldIds: [], requiredFieldIds: [], aggregationConfig: {}, visibilityRules: {} };
    const panels = source.panels?.some((panel) => panel.id === "principal") ? source.panels : [basePanels[0], ...(source.panels || basePanels)];
    // Configuração salva sem painel principal herda o padrão — menos o que ela já pôs em outro painel.
    const emOutrosPaineis = new Set(Object.entries(source.layout || {}).flatMap(([painel, ids]) => (painel === "principal" ? [] : ids || [])));
    const principalFields = source.layout?.principal?.length ? source.layout.principal : defaultLayout.principal.filter((id) => !emOutrosPaineis.has(id));
    // D-PROD-196: ordem da aba Geral salva antes da remoção de raça e idade
    // deixaria buracos na grade. Se ela ainda cita um id removido, vale a ordem
    // padrão (sem o que a configuração pôs em outro painel), mais os campos
    // extras que ela tinha, no fim.
    const geralSalvo = source.layout?.geral;
    const geral = Array.isArray(geralSalvo) && geralSalvo.some((id) => CAMPOS_REMOVIDOS_DO_LOTE.includes(id))
      ? [
          ...defaultLayout.geral.filter((id) => geralSalvo.includes(id) || !Object.values(source.layout || {}).flat().includes(id)),
          ...geralSalvo.filter((id) => !CAMPOS_REMOVIDOS_DO_LOTE.includes(id) && !defaultLayout.geral.includes(id)),
        ]
      : geralSalvo;
    /** @type {Record<string, string[]>} */
    let layout = { ...source.layout, principal: principalFields, ...(geral ? { geral } : {}) };
    // Etapa 2: o "nome" (Descrição) virou o rótulo automático; configuração salva que cita "nome" passa a citar "rotulo".
    layout = Object.fromEntries(Object.entries(layout).map(([painel, ids]) => [painel, (Array.isArray(ids) ? ids : []).map((id) => (id === "nome" ? "rotulo" : id))]));
    // Etapa 2: campo novo do padrão (forma do preço, despesas…) que a configuração salva não conhece entra no painel padrão dele.
    const conhecidos = new Set(Object.values(layout).flat());
    for (const [painel, ids] of Object.entries(defaultLayout)) {
      const novos = ids.filter((id) => !conhecidos.has(id));
      if (novos.length && panels.some((p) => p.id === painel)) layout[painel] = [...(layout[painel] || []), ...novos];
    }
    // Etapa 2: entrada nova — categoria, sexo, cabeças e peso vão nas LINHAS (uma por categoria), fora da grade.
    if (linhasEditaveis) {
      layout = Object.fromEntries(Object.entries(layout).map(([painel, ids]) => [painel, ids.filter((id) => !CAMPOS_DA_LINHA.includes(id))]));
    }
    return {
      ...source,
      panels,
      layout,
      hiddenFieldIds: (source.hiddenFieldIds || []).filter((id) => !["status", "numero_entrada"].includes(id))
    };
  })();
  const tabs = activeLayoutConfig.panels.filter((panel) => {
    if (panel.id === "principal") return false;
    if (panel.hidden) return false;
    return (activeLayoutConfig.layout?.[panel.id] || []).length > 0;
  });
  // D-PROD-881: a guia dos campos criados não entra na configuração da tela: quem a muda é o MAK Studio.
  const guias = mais ? [...tabs, { id: "mais", label: t("studio.maisCampos", "Mais campos") }] : tabs;

  // Etapa 2: o que vai abaixo dos campos de cada painel — as linhas da entrada (no painel do pasto de destino), as
  // contas da compra (no painel do preço) e o atalho QUARENTENA (no painel do identificador).
  /** @param {string} id */
  const painelDoCampo = (id) => tabs.find((t) => (activeLayoutConfig.layout?.[t.id] || []).includes(id))?.id;
  const painelDasLinhas = painelDoCampo("area_destino_id") ?? tabs[0]?.id;
  const painelDasContas = painelDoCampo("preco_forma") ?? painelDoCampo("tipo");
  const painelDoIdentificador = painelDoCampo("identificador_nome") ?? painelDoCampo("identificador_sigla");
  const linhasGravadas = Array.isArray(initialData?.linhas) ? initialData.linhas : [];
  /** @param {string} panelId */
  const extrasDoPainel = (panelId) => (
    <>
      {panelId === painelDasLinhas && (linhasEditaveis || linhasGravadas.length) ? (
        <LinhasDaEntrada
          linhas={linhasEditaveis ? linhas : linhasGravadas}
          onChange={mudarLinhas}
          categoriasManejo={categoriasManejo}
          compra={ehCompra}
          somenteLeitura={!linhasEditaveis || isReadOnly}
          erros={errosLinhas}
          mostrarIcone={useBase1Visual}
          onCriarCategoria={isReadOnly || !linhasEditaveis ? undefined : (nome, indice) => {
            linhaDoCadastroRapidoRef.current = indice;
            setCadastroRapido({ tipo: "categoria", nome });
          }}
        />
      ) : null}
      {panelId === painelDasContas && ehCompra ? (
        <ContasDaCompra contas={contas} />
      ) : null}
      {panelId === painelDoIdentificador && !isReadOnly ? (
        <div className="px-1 pt-1">
          <B1BotaoDeApoio
            rotulo={t("livestock.quarentenaNaChegada", "Quarentena na chegada")} onClick={aplicarQuarentena}
            noComputador={
              <button
                type="button"
                onClick={aplicarQuarentena}
                title={t("livestock.marcaOsAnimaisQueChegamComoQuarentena", "Marca os animais que chegam como QUARENTENA (sigla Q)")}
                className="ds-botao ds-botao--secundario h-8 rounded-[var(--ds-r-pill)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] px-3 max-md:px-4 text-xs text-[var(--ds-texto)] hover:bg-[var(--ds-superficie-2)]"
              >
                {t("livestock.quarentenaNaChegada", "Quarentena na chegada")}
              </button>
            }
          />
        </div>
      ) : null}
    </>
  );

  const saveLayoutConfig = (nextConfig) => {
    const normalized = {
      ...nextConfig,
      visibilityRules: nextConfig.visibilityRules || {},
      panels: nextConfig.panels,
      layout: { ...nextConfig.layout, principal: nextConfig.layout?.principal?.length ? nextConfig.layout.principal : defaultLayout.principal },
      hiddenFieldIds: (nextConfig.hiddenFieldIds || []).filter((id) => !["status", "numero_entrada"].includes(id))
    };
    setFormLayoutConfig(normalized);
    localStorage.setItem("cadastro_lotes_form_layout_config", JSON.stringify(normalized));
    localStorage.setItem("cadastro_lotes_table_aggregation_config", JSON.stringify(normalized.aggregationConfig || {}));
    window.dispatchEvent(new Event("cadastro-lotes-layout-updated"));
    const visiblePanels = normalized.panels.filter((panel) => !panel.hidden && panel.id !== "principal");
    if (!visiblePanels.some((panel) => panel.id === activeTab)) setActiveTab(visiblePanels[0]?.id || "geral");
  };

  const operationLabel = isDuplicating ? t("livestock.novoRegistroDuplicado", "NOVO REGISTRO DUPLICADO") : isEditing ? editMode ? t("livestock.edicaoDeRegistro", "EDIÇÃO DE REGISTRO") : t("livestock.visualizacaoDeRegistro", "VISUALIZAÇÃO DE REGISTRO") : t("livestock.novoRegistro", "NOVO REGISTRO");

  const camposPrincipais = (
    <>
      <DynamicFormRenderer
        panels={activeLayoutConfig.panels}
        fields={dynamicFields}
        layout={activeLayoutConfig.layout}
        hiddenFieldIds={!isReadOnly ? [...(activeLayoutConfig.hiddenFieldIds || []), "numero_entrada"] : activeLayoutConfig.hiddenFieldIds || []}
        lockedFieldIds={activeLayoutConfig.lockedFieldIds || []}
        requiredFieldIds={activeLayoutConfig.requiredFieldIds || []}
        visibilityRules={activeLayoutConfig.visibilityRules || {}}
        activePanelId="principal"
        values={formData}
        errors={errors}
        onChange={handleChange}
        readOnly={isReadOnly}
        visualVariant={useBase1Visual ? "base1" : "legacy"}
        grupos={GRUPOS_DO_FORMULARIO}
        />
    </>
  );

  if (layoutConfigOpen) {
    return (
      <section className="w-full h-full max-w-full bg-[var(--ds-superficie)] overflow-hidden">
        <LayoutConfiguratorDialog
          open={layoutConfigOpen}
          onOpenChange={setLayoutConfigOpen}
          inline
          panels={activeLayoutConfig.panels}
          fields={dynamicFields}
          layout={activeLayoutConfig.layout}
          hiddenFieldIds={!isReadOnly ? [...(activeLayoutConfig.hiddenFieldIds || []), "numero_entrada"] : activeLayoutConfig.hiddenFieldIds || []}
          lockedFieldIds={activeLayoutConfig.lockedFieldIds || []}
          requiredFieldIds={activeLayoutConfig.requiredFieldIds || []}
          aggregationConfig={activeLayoutConfig.aggregationConfig || {}}
          visibilityRules={activeLayoutConfig.visibilityRules || {}}
          defaultConfig={{ panels: basePanels, layout: defaultLayout, hiddenFieldIds: [], lockedFieldIds: [], requiredFieldIds: [], aggregationConfig: {}, visibilityRules: {} }}
          onSave={saveLayoutConfig} />
        
      </section>);

  }

  const formInner = (
    <>
      <TopNoticeDialog
        open={noticeDialog.open}
        onOpenChange={(open) => setNoticeDialog((prev) => ({ ...prev, open }))}
        badge="AVISO"
        title={noticeDialog.title}
        description={noticeDialog.description}
        type="warning"
        confirmText={t("common.entendi", "Entendi")}
      />
      <form
        ref={formRef}
        id={toolbarActions ? FORMULARIO_LOTE_ID : undefined}
        onSubmit={handleSubmit}
        className={`bg-[var(--ds-superficie)] h-full min-h-0 overflow-hidden flex flex-col ${useBase1Visual ? "cadastro-b1" : ""}`}
        noValidate
        data-densidade={useBase1Visual ? "compacto" : undefined}
      >
        {!embedded ? (
          <LegacyRecordToolbar
            title={`${formData.numero_entrada ? `${formData.numero_entrada} - ` : ""}${isEditing && !isDuplicating ? (initialData?.rotulo || rotuloAtual) : isDuplicating ? t("livestock.duplicarEntradaDeAnimais", "Duplicar entrada de animais") : t("livestock.novaEntradaDeAnimais", "Nova entrada de animais")}`}
            badgeLabel="ENTRADA"
            operationLabel={operationLabel}
            showSaveActions={editMode}
            showEditAction={isReadOnly}
            showDeleteDuplicateActions={isEditing && !editMode && !isDuplicating}
            onCancel={onCancel}
            onSave={() => formRef.current?.requestSubmit()}
            onBack={null}
            onSettingsClick={null}
            onEditRecord={() => setEditMode(true)}
            onLayoutConfigClick={() => { if (filterOpen) onToggleFilter?.(); setLayoutConfigOpen(true); }}
            onToggleView={onToggleView}
            total={total}
            currentIndex={currentIndex}
            onNew={onNew}
            onFirst={onFirst}
            onPrevious={onPrevious}
            onNext={onNext}
            onLast={onLast}
            onDelete={onDelete}
            onDuplicate={onDuplicate}
            onRefresh={onRefresh}
            filterOpen={filterOpen}
            filterActive={filterActive}
            onToggleFilter={onToggleFilter}
            onClearFilter={onClearFilter}
            onAttachClick={onAttachClick}
            attachDisabled={attachDisabled} />
        ) : null}


        <div className={`flex-1 min-h-0 overflow-y-auto pb-6 pr-2${useBase1Visual ? " b1-form-rolagem" : ""}`}>
          {isEditing && !isDuplicating && correcaoEntrada ? (
            <div
              role="status"
              data-testid="correcao-entrada-aviso"
              data-estado={correcaoEntrada.estado}
              className={`mx-2 mt-2 rounded-[var(--ds-r-card)] border px-3 py-2 text-[var(--ds-t-rotulo)] leading-snug ${correcaoEntrada.estado === ESTADOS_CORRECAO.ELEGIVEL ? "border-[var(--ds-acento-anel)] bg-[var(--ds-acento-anel)] text-[var(--ds-acento-texto)]" : correcaoEntrada.estado === ESTADOS_CORRECAO.CONSULTANDO ? "border-[var(--ds-linha)] bg-[var(--ds-superficie-2)] text-[var(--ds-texto-2)]" : "border-[var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] text-[var(--ds-aviso-texto)]"}`}
            >
              {correcaoEntrada.estado === ESTADOS_CORRECAO.CONSULTANDO && t("livestock.verificandoNoServidorSeAEntradaPode", "Verificando no servidor se a entrada pode ser corrigida…")}
              {correcaoEntrada.estado === ESTADOS_CORRECAO.ELEGIVEL && (
                <>
                  {t("livestock.entradaSemRegistrosDepoisDelaQuantidadeDa", "Entrada sem registros depois dela: quantidade da entrada, peso de entrada, data, categoria, sexo, setor e área de entrada podem ser corrigidos. A correção reescreve o próprio lançamento (não é movimentação) e fica registrada com o motivo.")}
                </>
              )}
              {correcaoEntrada.estado === ESTADOS_CORRECAO.BLOQUEADO && (
                <>{tn("livestock.aEntradaNaoPodeSerCorrigidaQuantidade", "A entrada não pode ser corrigida: {{mensagem}}. Quantidade, peso, data, categoria, sexo, setor e área de entrada ficam como lançados.", { mensagem: correcaoEntrada.mensagem })}</>
              )}
              {correcaoEntrada.estado === ESTADOS_CORRECAO.ERRO && (
                <>{tn("livestock.naoFoiPossivelVerificarSeAEntrada", "Não foi possível verificar se a entrada pode ser corrigida{{valor}}. Os campos da entrada ficam bloqueados.", { valor: correcaoEntrada.mensagem ? ` (${correcaoEntrada.mensagem})` : "" })}</>
              )}
              {soMaisCampos ? <p className="mt-1 font-semibold" data-testid="entrada-so-mais-campos">{t("livestock.soOsDeMaisCamposPodemMudar", "Só os campos de Mais campos podem mudar.")}</p> : null}
              {corrigindoEntrada && !isReadOnly && (
                <label className="mt-1.5 flex flex-col gap-0.5" data-field="motivo_correcao">
                  <span className="font-semibold">{t("livestock.motivoDaCorrecaoObrigatorioSeMudarAlgum", "Motivo da correção (obrigatório se mudar algum campo da entrada)")}</span>
                  <input
                    value={motivoCorrecao}
                    onChange={(e) => { setMotivoCorrecao(e.target.value); setErrors((prev) => ({ ...prev, motivo_correcao: false })); }}
                    placeholder={t("livestock.exQuantidadeDigitadaErrada", "Ex.: Quantidade digitada errada")}
                    aria-label={t("livestock.motivoDaCorrecao", "Motivo da correção")}
                    maxLength={500}
                    className={`h-[var(--ds-h-compacto)] rounded-[var(--ds-r-campo)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] px-3 text-xs text-[var(--ds-texto)] ${/** @type {any} */ (errors).motivo_correcao ? "border-[var(--ds-erro-borda)] bg-[var(--ds-erro-fundo)]" : ""}`}
                  />
                </label>
              )}
            </div>
          ) : null}
          {/* D-PROD-164: no visual Base1 os campos principais ficam dentro do cartão da primeira aba. */}
          {useBase1Visual ? null : (
          <fieldset className={isReadOnly ? "pointer-events-none [&_input]:cursor-default [&_textarea]:cursor-default [&_button]:cursor-default" : ""}>
            <div className="px-4 md:px-8 py-1 max-w-[780px]">
              {camposPrincipais}
            </div>
          </fieldset>
          )}

          {useBase1Visual ? (
            <Base1PanelTabs
              tabs={guias}
              value={activeTab}
              onChange={setActiveTab}
              preferenceKey="motorbase1_lotes_panel_style"
              animate={!isReadOnly}
              animationKey={initialData?.id ?? initialData?.numero_entrada ?? "novo"}
              className="min-h-[360px] py-1 px-2"
              renderPanel={(panelId) => (panelId === "mais" && mais ? (
                <mais.Bloco ref={maisRef} mais={mais} registro={initialData ?? null} editando={!isReadOnly || soMaisCampos} />
              ) : (
                <fieldset
                  className={
                    isReadOnly
                      ? "pointer-events-none [&_input]:cursor-default [&_textarea]:cursor-default [&_button]:cursor-default min-w-0 border-0 p-0 m-0"
                      : "min-w-0 border-0 p-0 m-0"
                  }
                >
                  {panelId === tabs[0]?.id ? camposPrincipais : null}
                  <DynamicFormRenderer
                    panels={tabs}
                    fields={dynamicFields}
                    layout={activeLayoutConfig.layout}
                    hiddenFieldIds={!isReadOnly ? [...(activeLayoutConfig.hiddenFieldIds || []), "numero_entrada"] : activeLayoutConfig.hiddenFieldIds || []}
                    lockedFieldIds={activeLayoutConfig.lockedFieldIds || []}
                    requiredFieldIds={activeLayoutConfig.requiredFieldIds || []}
                    visibilityRules={activeLayoutConfig.visibilityRules || {}}
                    activePanelId={panelId}
                    values={formData}
                    errors={errors}
                    onChange={handleChange}
                    readOnly={isReadOnly}
                    visualVariant="base1"
                    grupos={GRUPOS_DO_FORMULARIO}
                  />
                  {extrasDoPainel(panelId)}
                </fieldset>
              ))}
            />
          ) : (
            <>
              <LegacyTabs tabs={tabs} activeTab={activeTab} onChange={setActiveTab} />
              <fieldset
                className={
                  isReadOnly
                    ? "pointer-events-none [&_input]:cursor-default [&_textarea]:cursor-default [&_button]:cursor-default"
                    : ""
                }
              >
                <div className="min-h-[360px] py-1 px-4 md:px-8">
                  <div className="max-w-[780px] space-y-1">
                    <DynamicFormRenderer
                      panels={tabs}
                      fields={dynamicFields}
                      layout={activeLayoutConfig.layout}
                      hiddenFieldIds={!isReadOnly ? [...(activeLayoutConfig.hiddenFieldIds || []), "numero_entrada"] : activeLayoutConfig.hiddenFieldIds || []}
                      lockedFieldIds={activeLayoutConfig.lockedFieldIds || []}
                      requiredFieldIds={activeLayoutConfig.requiredFieldIds || []}
                      visibilityRules={activeLayoutConfig.visibilityRules || {}}
                      activePanelId={activeTab}
                      values={formData}
                      errors={errors}
                      onChange={handleChange}
                      readOnly={isReadOnly}
                      visualVariant="legacy"
                    />
                    {extrasDoPainel(activeTab)}
                  </div>
                </div>
              </fieldset>
            </>
          )}

        {embedded && !toolbarActions ? (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--ds-linha)] px-4 py-2 bg-[var(--ds-superficie-2)]">
            {onAttachClick ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={onAttachClick}
                disabled={attachDisabled}
              >
                {t("common.anexos", "Anexos")}
              </Button>
            ) : null}
            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={onCancel}>
              {t("common.cancelar", "Cancelar")}
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-7 text-xs"
              disabled={isSubmitting}
              onClick={() => formRef.current?.requestSubmit()}
            >
              {isSubmitting ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}
            </Button>
          </div>
        ) : null}

        </div>
      </form>
    </>
  );

  const cadastrosRapidos = (
    <>
      <CadastroRapidoSetor
        open={cadastroRapido?.tipo === "setor"}
        onClose={() => setCadastroRapido(null)}
        empresaId={empresaSelecionadaId}
        nomeInicial={cadastroRapido?.nome ?? ""}
        onCreated={(setor) => {
          if (!setor?.id) return;
          setIsDirty(true);
          setFormData((prev) => ({ ...prev, setor_id: setor.id, area_destino_id: "" }));
          setErrors((prev) => ({ ...prev, setor_id: false, area_destino_id: false }));
        }}
      />
      <CadastroRapidoCategoriaManejo
        open={cadastroRapido?.tipo === "categoria"}
        onClose={() => setCadastroRapido(null)}
        empresaId={empresaSelecionadaId}
        nomeInicial={cadastroRapido?.nome ?? ""}
        onCreated={(categoria) => {
          if (!categoria?.id) return;
          const linha = linhaDoCadastroRapidoRef.current;
          linhaDoCadastroRapidoRef.current = null;
          // Etapa 2: o cadastro rápido pedido numa linha preenche aquela linha.
          if (linha !== null && linhasEditaveis) {
            mudarLinhas(linhas.map((l, i) => (i === linha ? {
              ...l,
              categoria_manejo_id: categoria.id,
              categoria_manejo_nome: categoria.nome || "",
              categoria: categoriaOficialDaCategoriaManejo(categoria) || categoria.nome || "",
              ...(categoria.sexo ? { sexo: categoria.sexo } : {}),
            } : l)));
            return;
          }
          handleChange("categoria_manejo_id", categoria.id);
        }}
      />
    </>
  );

  if (useBase1Visual) {
    return (
      <CadastroFormShell embedded={embedded} className="h-full min-h-0 overflow-hidden">
        {formInner}
        {cadastrosRapidos}
      </CadastroFormShell>
    );
  }

  return (
    <div className={`h-full min-h-0 overflow-hidden ${embedded ? "rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] shadow-[var(--ds-s1)] bg-[var(--ds-superficie)]" : "bg-[var(--ds-superficie)]"}`}>
      {formInner}
      {cadastrosRapidos}
    </div>
  );
}