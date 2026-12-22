import React, { useEffect, useState } from "react";
import { versaoVista } from "@/lib/offline/versaoVista";
import { listarSetoresAtivos, criarArea, atualizarArea } from "@/services/mapaService";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  areaHectares,
  toPersistedCoords,
  parseVertices,
  inspectVertices,
  validatePolygonForSave,
} from "@/lib/geografia";

import { toast } from "sonner";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import B1Select from "@/components/cadastro/base1/B1Select";
import { B1TituloInterno } from "@/components/cadastro/base1/B1Linha";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";
import {
  APROVEITAMENTO,
  CORES_DISPONIVEIS as CORES_CADASTRO,
  TIPOS_CULTURAS,
  TIPOS_INFRAESTRUTURA,
  TIPOS_USO,
  lerHectares,
  lerHectaresDigitados,
  pendenciasDaArea,
  usoExploraArea,
} from "@/domain/areas/regrasCadastroArea";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { listarCulturas } from "@/services/culturaCadastroService";
import { culturasParaArea, rotuloCultura } from "@/domain/areas/culturaDaArea";
import { ALTURA_MAXIMA_CM, DIAS_DESCANSO_MAXIMO, formatarAlturaCm, lerAlturaCm, lerDiasDescanso } from "@/domain/pastagem/parametrosManejo";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

// Listas e regras compartilhadas com a importação por arquivo (D-PROD-90).
const CORES_DISPONIVEIS = CORES_CADASTRO;

export const FORMULARIO_AREA_ID = "formulario-area-b1";

/**
 * Hectares no formato da tela (pt-BR): o número 10.5 da API vira "10,50". Sempre com
 * vírgula (mínimo 2 casas), para o leitor nunca confundir o ponto de milhar com decimal.
 * @param {unknown} val
 * @param {number} [maxCasas] casas decimais máximas (a coluna guarda até 4)
 */
const formatHa = (val, maxCasas = 2) => {
  if (!val && val !== 0) return '';
  const num = typeof val === 'number' ? val : lerHectares(val);
  if (typeof num !== 'number' || Number.isNaN(num)) return String(val);
  return numeroNaTela(num, { minimumFractionDigits: 2, maximumFractionDigits: maxCasas });
};

/**
 * Tipo de infraestrutura de uma área gravada. Não há coluna própria: o servidor
 * guarda o tipo em `tipo_pastagem` (regrasCadastroArea.js), então a edição lê de lá
 * — o mesmo fallback do catálogo do mapa e de `ehCurral`.
 */
const tipoInfraestruturaDoItem = (item) => {
  if (item?.tipo_infraestrutura) return item.tipo_infraestrutura;
  if (item?.tipo_cultura !== 'Infraestrutura') return '';
  const tipo = String(item?.tipo_pastagem || '').trim();
  return TIPOS_INFRAESTRUTURA.find((t) => t.toLowerCase() === tipo.toLowerCase()) || tipo;
};

/**
 * Detalhes da área (D-PROD-174: campos e listas do motor Base1).
 * `layout="painel"` (padrão): o painel do desenho no mapa, uma coluna, com Cancelar/Salvar.
 * `layout="registro"`: o registro do Cadastro de Áreas; quem salva é a barra do motor (form `formId`),
 * e `readOnly` mostra os campos travados até o "Editar".
 */
export default function FormularioArea({
  coordenadas,
  onSave = (gravada) => void gravada,
  onCancel = () => {},
  item,
  onCorChange = null,
  layout = "painel",
  formId = FORMULARIO_AREA_ID,
  readOnly = false,
  onSalvandoChange = null,
  /** D-PROD-385 (editor no mapa): na área nova, a pastejada já vem igual à área total do desenho (a pessoa pode mudar) */
  pastejadaIgualTotal = false,
}) {
  const empresaSelecionadaId = useEmpresaSelecionadaId();
  const [coordenadasGPS] = useState(coordenadas);
  const [invalidFields, setInvalidFields] = useState([]);
  const [formData, setFormData] = useState({
    nome: item?.nome || "",
    sigla: item?.sigla || "",
    numero_area: item?.numero_area || "",
    setor_id: item?.setor_id || "",
    setor_nome: item?.setor_nome || "",
    // No formato da tela ("18,437"): o número cru "18.437" seria lido como 18.437 hectares (ponto de milhar) ao gravar.
    area_total: item?.tamanho_hectares != null && item?.tamanho_hectares !== "" ? formatHa(item.tamanho_hectares, 4) : "",
    area_pastejada: item?.area_pastejada != null && item?.area_pastejada !== "" ? formatHa(item.area_pastejada, 4) : "",
    aproveitamento: item?.aproveitamento_classificacao || "Média",
    tipo_cultura: item?.tipo_cultura || "Pastagem",
    // Em Infraestrutura, `tipo_pastagem` gravado é o tipo da infraestrutura (vai para o campo
    // abaixo); no estado do formulário fica o marcador que a troca de uso já usa.
    tipo_pastagem: item?.tipo_cultura === "Infraestrutura" ? "Infraestrutura" : item?.tipo_pastagem || "",
    tipo_infraestrutura: tipoInfraestruturaDoItem(item),
    // D-PROD-216: a cultura do cadastro de Culturas da fazenda (vazia na área antiga, que guarda só o texto).
    cultura_id: item?.cultura_id || "",
    // D-PROD-223: parâmetros próprios do pasto (vazio = os da cultura).
    altura_entrada_cm: formatarAlturaCm(item?.altura_entrada_cm),
    altura_saida_cm: formatarAlturaCm(item?.altura_saida_cm),
    dias_descanso: item?.dias_descanso == null ? "" : String(item.dias_descanso),
    cor: item?.cor || item?.coordenadas?.cor || CORES_DISPONIVEIS[4].cor,
    observacoes: item?.observacoes || "",
  });

  // Prévia no mapa acompanha a cor escolhida antes de salvar (D-PROD-67); opcional.
  useEffect(() => {
    onCorChange?.(formData.cor);
  }, [formData.cor, onCorChange]);

  const { data: setores = [] } = useQuery({
    queryKey: ["setores-form-area", empresaSelecionadaId],
    queryFn: async () => {
      const all = await listarSetoresAtivos(empresaSelecionadaId);
      return all.filter((setor) => setor.empresa_id === empresaSelecionadaId && setor.ativo !== false);
    },
    enabled: !!empresaSelecionadaId,
    initialData: [],
  });

  // D-PROD-216: as culturas da fazenda (cadastro de Culturas). Sem permissão de leitura, erro ou lista vazia, o
  // formulário continua com a lista fixa de antes (o texto em `tipo_pastagem`), sem ligar cultura nenhuma.
  const { data: culturasDaFazenda = [] } = useQuery({
    queryKey: ["culturas-form-area", empresaSelecionadaId],
    queryFn: async () => {
      try {
        const lista = await listarCulturas(empresaSelecionadaId);
        return Array.isArray(lista) ? lista : [];
      } catch {
        return [];
      }
    },
    enabled: !!empresaSelecionadaId,
    initialData: [],
    retry: false,
  });
  const culturasOferecidas = culturasParaArea(culturasDaFazenda, item?.cultura_id || null);

  const handleChange = (field, value) => { setFormData((prev) => ({ ...prev, [field]: value })); setInvalidFields((prev) => prev.filter((item) => item !== field)); };

  const createAreaMutation = useMutation({
    /** @param {Record<string, any>} data */
    mutationFn: async (data) => {
      if (item) {
        return atualizarArea(item.id, {
          ...data,
          // D-PROD-344: a versão da área que a pessoa abriu; o servidor só grava se ela ainda está nela.
          ...versaoVista(item),
          coordenadas: {
            coords: toPersistedCoords(coordenadasGPS || coordenadas || item.coordenadas?.coords),
            cor: data.cor,
          },
        });
      }
      // `numero_area` e `setor_nome` são do servidor (sequência e linha do
      // setor); o cliente não calcula nem envia (D-PROD-31, D-PROD-90 R1).
      return criarArea({
        ...data,
        empresa_id: empresaSelecionadaId,
        quantidade_atual: 0,
        status_ocupacao: 'Disponível',
        ativo: true,
        coordenadas: { coords: toPersistedCoords(coordenadasGPS || coordenadas), cor: data.cor },
      });
    },
    onSuccess: (gravada) => { toast.success(item ? t("inventory.areaAtualizada", "Área atualizada!") : t("inventory.areaCadastrada", "Área cadastrada!")); onSave(gravada); },
    // O motivo vem do servidor quando ele diz qual é (outra pessoa alterou a área, nome repetido, sem permissão…).
    onError: (erro) => { toast.error(getApiErrorMessage(erro, item ? t("inventory.erroAoAtualizarArea", "Erro ao atualizar área") : t("inventory.erroAoCadastrarArea", "Erro ao cadastrar área"))); },
  });

  useEffect(() => {
    onSalvandoChange?.(createAreaMutation.isPending);
  }, [createAreaMutation.isPending, onSalvandoChange]);


  React.useEffect(() => {
    const coords = parseVertices(coordenadasGPS || coordenadas);
    if (coords.length >= 3) {
      const areaHa = areaHectares(coords);
      setFormData((prev) => ({
        ...prev,
        area_total: formatHa(areaHa),
        ...(pastejadaIgualTotal && !item && !prev.area_pastejada ? { area_pastejada: formatHa(areaHa) } : {}),
      }));
    }
  }, [coordenadasGPS, coordenadas]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (readOnly) return;
    const infraestrutura = formData.tipo_cultura === 'Infraestrutura';
    const comCadastroDeCultura = culturasOferecidas.length > 0 && usoExploraArea(formData.tipo_cultura);
    // "1.234,56" e "1.500" (pt-BR, ponto de milhar) e "10.5" (ponto decimal do teclado):
    // "1.500" é 1500 ha, como nos demais formulários; "10.5" continua 10,5.
    const haDigitado = (valor) => lerHectaresDigitados(valor);
    // Mesma regra da importação por arquivo (D-PROD-90): Reserva/APP não exigem
    // cultura e aceitam 0 de pastejada; pastejada nunca passa da área total.
    const pendencias = pendenciasDaArea({
      nome: formData.nome,
      setor_id: formData.setor_id,
      tipo_cultura: formData.tipo_cultura,
      tipo_pastagem: infraestrutura ? formData.tipo_infraestrutura : formData.tipo_pastagem,
      cultura_id: usoExploraArea(formData.tipo_cultura) ? formData.cultura_id || null : null,
      area_pastejada: infraestrutura ? null : haDigitado(formData.area_pastejada),
      total_ha: infraestrutura ? null : haDigitado(formData.area_total),
    });
    const missing = pendencias.map((p) => p.campo);
    if (!infraestrutura && !formData.area_total) missing.push("area_total");
    if (missing.length) {
      setInvalidFields(missing);
      const outra = pendencias.find((p) => !/^(Informe|Escolha)/.test(p.mensagem));
      toast.error(outra ? outra.mensagem : t("inventory.preenchaOsCamposObrigatorios", "Preencha os campos obrigatórios."));
      return;
    }

    // D-PROD-223: parâmetros do pasto — só para usos com cultura; vazio = os da cultura.
    const comParametros = usoExploraArea(formData.tipo_cultura);
    const entradaPasto = comParametros ? lerAlturaCm(formData.altura_entrada_cm) : null;
    const saidaPasto = comParametros ? lerAlturaCm(formData.altura_saida_cm) : null;
    const diasPasto = comParametros ? lerDiasDescanso(formData.dias_descanso) : null;
    const parametrosInvalidos = [
      ...(entradaPasto === undefined ? ["altura_entrada_cm"] : []),
      ...(saidaPasto === undefined ? ["altura_saida_cm"] : []),
      ...(diasPasto === undefined ? ["dias_descanso"] : []),
    ];
    if (parametrosInvalidos.length) {
      setInvalidFields(parametrosInvalidos);
      toast.error(t("inventory.parametrosDoPastoAlturasEmCmMaiores", "Parâmetros do pasto: alturas em cm, maiores que 0 e até {{ALTURA_MAXIMA_CM}}, com 1 casa; dias de descanso de 1 a {{DIAS_DESCANSO_MAXIMO}}.", { ALTURA_MAXIMA_CM, DIAS_DESCANSO_MAXIMO }));
      return;
    }
    if (entradaPasto != null && saidaPasto != null && saidaPasto >= entradaPasto) {
      setInvalidFields(["altura_saida_cm"]);
      toast.error(t("inventory.aAlturaDeSaidaDoPastoPrecisa", "A altura de saída do pasto precisa ser menor que a de entrada."));
      return;
    }

    const rawCoords = coordenadasGPS || coordenadas || item?.coordenadas?.coords;
    const inspected = inspectVertices(rawCoords);
    if (Array.isArray(rawCoords) && inspected.invalidCount > 0) {
      toast.error(
        t("inventory.naoEPossivelSalvarVerticeSInvalido", "Não é possível salvar: {{invalidCount}} vértice(s) inválido(s) na geometria. Corrija no mapa antes de sobrescrever.", { invalidCount: inspected.invalidCount })
      );
      return;
    }
    const coords = inspected.vertices.length ? inspected.vertices : parseVertices(rawCoords);
    const polyCheck = validatePolygonForSave(coords);
    if (!polyCheck.ok && formData.tipo_cultura !== "Infraestrutura") {
      toast.error(polyCheck.reason || t("inventory.poligonoInvalido", "Polígono inválido"));
      return;
    }
    let tamanhoHectares = 0;
    if (coords.length >= 3) {
      tamanhoHectares = parseFloat(areaHectares(coords).toFixed(2));
    }
    const totalDigitado = haDigitado(formData.area_total);
    const pastejadaDigitada = haDigitado(formData.area_pastejada);

    createAreaMutation.mutate({
      nome: formData.nome.toUpperCase(),
      sigla: formData.sigla?.toUpperCase(),
      setor_id: formData.setor_id,
      aproveitamento_classificacao: formData.aproveitamento,
      tipo_cultura: formData.tipo_cultura,
      tipo_pastagem: formData.tipo_cultura === 'Infraestrutura' ? formData.tipo_infraestrutura : formData.tipo_pastagem,
      tipo_infraestrutura: formData.tipo_cultura === 'Infraestrutura' ? formData.tipo_infraestrutura : undefined,
      tamanho_hectares: formData.tipo_cultura === 'Infraestrutura' ? 0 : (Number.isFinite(totalDigitado) && totalDigitado) || tamanhoHectares,
      area_pastejada: formData.tipo_cultura === 'Infraestrutura' ? 0 : (Number.isFinite(pastejadaDigitada) ? pastejadaDigitada : 0),
      observacoes: formData.observacoes?.toUpperCase(),
      cor: formData.cor,
      // D-PROD-216: só com a lista do cadastro na tela; sem ela, a cultura gravada não é tocada.
      ...(comCadastroDeCultura ? { cultura_id: formData.cultura_id || null } : {}),
      // D-PROD-223: vazio (ou uso sem cultura) grava null — vale o da cultura.
      altura_entrada_cm: entradaPasto == null ? null : String(entradaPasto),
      altura_saida_cm: saidaPasto == null ? null : String(saidaPasto),
      dias_descanso: diasPasto ?? null,
    });
  };

  const registro = layout === "registro";
  /** Largura do campo: no registro, a grade do motor; no painel do desenho, uma coluna. */
  const larg = (n) => (registro ? n : 12);
  const infraestrutura = formData.tipo_cultura === "Infraestrutura";
  const comCadastroDeCultura = culturasOferecidas.length > 0 && usoExploraArea(formData.tipo_cultura);
  const culturaEscolhida = culturasOferecidas.find((c) => c.id === formData.cultura_id) || (item?.cultura?.id === formData.cultura_id ? item.cultura : null);
  const textoDaCultura = culturaEscolhida ? rotuloCultura(culturaEscolhida) : formData.cultura_id ? String(formData.tipo_pastagem || "") : mostrarGravado(String(formData.tipo_pastagem || ""));
  // Área ligada a uma cultura, sem a lista do cadastro na tela (sem permissão ou erro): o campo fica travado com o
  // nome da cultura, e a cultura gravada não é tocada.
  const culturaTravada = !comCadastroDeCultura && Boolean(formData.cultura_id) && usoExploraArea(formData.tipo_cultura);
  const dicaDaCultura =
    comCadastroDeCultura && !formData.cultura_id && formData.tipo_pastagem
      ? t("inventory.culturaAnteriorEscolhaADoCadastro", "Cultura anterior: {{tipo_pastagem}} — escolha a do cadastro", { tipo_pastagem: mostrarGravado(String(formData.tipo_pastagem)).toUpperCase() })
      : culturaTravada
        ? t("inventory.culturaDoCadastroDeCulturas", "Cultura do cadastro de Culturas")
        : undefined;
  const bloqueado = readOnly || createAreaMutation.isPending;
  const erro = (campo) => (invalidFields.includes(campo) ? t("inventory.obrigatorio", "Obrigatório") : undefined);
  /** D-PROD-223: parâmetro do pasto inválido (não é campo obrigatório). */
  const erroParametro = (campo, texto = t("inventory.invalido", "Inválido")) => (invalidFields.includes(campo) ? texto : undefined);
  const nomeDoSetor = setores.find((s) => s.id === formData.setor_id)?.nome || formData.setor_nome || "";

  return (
    <form
      id={formId}
      onSubmit={handleSubmit}
      className={`b1 mg-b1-form-grid w-full min-h-0 ${registro ? "" : "mt-1"}`}
      noValidate
      data-testid="b1-form-area"
      data-densidade={DENSIDADE_BASE1}
    >
      {!infraestrutura && (
        <>
          <B1Field label={t("inventory.areaTotalHa", "Área total (ha)")} required span={larg(3)} hasValue={Boolean(formData.area_total)} locked error={erro("area_total")}>
            <input type="text" value={formData.area_total} readOnly className={B1_FIELD_CTL_CLS} />
          </B1Field>
          <B1Field
            label={t("inventory.areaPastejadaOuAravelHa", "Área pastejada ou arável (ha)")}
            required
            span={larg(3)}
            hasValue={Boolean(formData.area_pastejada)}
            locked={readOnly}
            disabled={bloqueado && !readOnly}
            error={erro("area_pastejada")}
          >
            <input
              type="text"
              inputMode="decimal"
              value={formData.area_pastejada}
              onChange={(e) => handleChange("area_pastejada", e.target.value)}
              className={B1_FIELD_CTL_CLS}
              readOnly={readOnly}
            />
          </B1Field>
        </>
      )}

      <B1Field label={t("common.nome", "Nome")} required span={larg(infraestrutura ? 8 : 4)} hasValue={Boolean(formData.nome)} locked={readOnly} error={erro("nome")}>
        <input
          type="text"
          value={formData.nome}
          onChange={(e) => handleChange("nome", e.target.value)}
          className={`${B1_FIELD_CTL_CLS} uppercase`}
          readOnly={readOnly}
        />
      </B1Field>

      <B1Field label={t("inventory.sigla", "Sigla")} span={larg(infraestrutura ? 4 : 2)} hasValue={Boolean(formData.sigla)} locked={readOnly}>
        <input
          type="text"
          value={formData.sigla}
          onChange={(e) => handleChange("sigla", e.target.value.toUpperCase())}
          className={`${B1_FIELD_CTL_CLS} uppercase`}
          maxLength={10}
          readOnly={readOnly}
        />
      </B1Field>

      <B1Field label={t("inventory.setor", "Setor")} required span={larg(4)} hasValue={Boolean(formData.setor_id)} locked={readOnly} error={erro("setor_id")}>
        {readOnly ? (
          <input type="text" readOnly value={nomeDoSetor.toUpperCase()} className={B1_FIELD_CTL_CLS} />
        ) : (
          <B1Select
            aria-label={t("inventory.setor", "Setor")}
            value={formData.setor_id || ""}
            onChange={(e) => {
              const setor = setores.find((s) => s.id === e.target.value);
              handleChange("setor_id", e.target.value);
              handleChange("setor_nome", setor?.nome || "");
            }}
            className={B1_FIELD_CTL_CLS}
            semOpcaoVazia
            maiusculas
          >
            {setores.map((setor) => (
              <option key={setor.id} value={setor.id}>
                {setor.nome}
              </option>
            ))}
          </B1Select>
        )}
      </B1Field>

      <B1Field label={t("inventory.tipoDeUso", "Tipo de uso")} required span={larg(4)} hasValue={Boolean(formData.tipo_cultura)} locked={readOnly}>
        {readOnly ? (
          <input type="text" readOnly value={mostrarGravado(String(formData.tipo_cultura || "")).toUpperCase()} className={B1_FIELD_CTL_CLS} />
        ) : (
          <B1Select
            aria-label={t("inventory.tipoDeUso", "Tipo de uso")}
            value={formData.tipo_cultura}
            onChange={(e) => {
              const v = e.target.value;
              setFormData((prev) => ({
                ...prev,
                tipo_cultura: v,
                tipo_pastagem: v === "Infraestrutura" ? "Infraestrutura" : prev.tipo_pastagem === "Infraestrutura" ? "" : prev.tipo_pastagem,
                tipo_infraestrutura: v === "Infraestrutura" ? prev.tipo_infraestrutura : "",
              }));
            }}
            className={B1_FIELD_CTL_CLS}
            semOpcaoVazia
            maiusculas
          >
            {TIPOS_USO.map((tipo) => (
              <option key={tipo} value={tipo}>
                {mostrarGravado(tipo)}
              </option>
            ))}
          </B1Select>
        )}
      </B1Field>

      {infraestrutura ? (
        <B1Field
          label={t("inventory.tipoDeInfraestrutura", "Tipo de infraestrutura")}
          required
          span={larg(4)}
          hasValue={Boolean(formData.tipo_infraestrutura)}
          locked={readOnly}
          error={erro("tipo_infraestrutura")}
        >
          {readOnly ? (
            <input type="text" readOnly value={mostrarGravado(String(formData.tipo_infraestrutura || "")).toUpperCase()} className={B1_FIELD_CTL_CLS} />
          ) : (
            <B1Select
              aria-label={t("inventory.tipoDeInfraestrutura", "Tipo de infraestrutura")}
              value={formData.tipo_infraestrutura || ""}
              onChange={(e) => handleChange("tipo_infraestrutura", e.target.value)}
              className={B1_FIELD_CTL_CLS}
              semOpcaoVazia
              maiusculas
            >
              {TIPOS_INFRAESTRUTURA.map((tipo) => (
                <option key={tipo} value={tipo}>
                  {mostrarGravado(tipo)}
                </option>
              ))}
            </B1Select>
          )}
        </B1Field>
      ) : (
        <>
          <B1Field
            label={comCadastroDeCultura || culturaTravada ? t("inventory.cultura", "Cultura") : t("inventory.tipoDeCultura", "Tipo de cultura")}
            required={usoExploraArea(formData.tipo_cultura)}
            span={larg(4)}
            hasValue={Boolean(comCadastroDeCultura ? formData.cultura_id || formData.tipo_pastagem : formData.tipo_pastagem)}
            locked={readOnly || culturaTravada}
            error={erro("tipo_pastagem")}
            dica={readOnly ? undefined : dicaDaCultura}
          >
            {readOnly || culturaTravada ? (
              <input type="text" readOnly aria-label={t("inventory.cultura", "Cultura")} value={textoDaCultura.toUpperCase()} className={B1_FIELD_CTL_CLS} />
            ) : comCadastroDeCultura ? (
              <B1Select
                aria-label={t("inventory.cultura", "Cultura")}
                value={formData.cultura_id || ""}
                onChange={(e) => {
                  const escolhida = culturasOferecidas.find((c) => c.id === e.target.value);
                  setFormData((prev) => ({ ...prev, cultura_id: e.target.value, tipo_pastagem: escolhida ? String(escolhida.nome || "") : prev.tipo_pastagem }));
                  setInvalidFields((prev) => prev.filter((campo) => campo !== "tipo_pastagem"));
                }}
                className={B1_FIELD_CTL_CLS}
                semOpcaoVazia={Boolean(formData.cultura_id)}
                maiusculas
              >
                {formData.cultura_id ? null : <option value="" />}
                {culturasOferecidas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {rotuloCultura(c)}
                  </option>
                ))}
              </B1Select>
            ) : (
              <B1Select
                aria-label={t("inventory.tipoDeCultura", "Tipo de cultura")}
                value={formData.tipo_pastagem || ""}
                onChange={(e) => handleChange("tipo_pastagem", e.target.value)}
                className={B1_FIELD_CTL_CLS}
                semOpcaoVazia
                maiusculas
              >
                {usoExploraArea(formData.tipo_cultura) ? null : <option value="" />}
                {TIPOS_CULTURAS.map((tipo) => (
                  <option key={tipo} value={tipo}>
                    {mostrarGravado(tipo)}
                  </option>
                ))}
              </B1Select>
            )}
          </B1Field>

          <B1Field label={t("inventory.aproveitamento", "Aproveitamento")} span={larg(4)} hasValue={Boolean(formData.aproveitamento)} locked={readOnly}>
            {readOnly ? (
              <input type="text" readOnly value={mostrarGravado(String(formData.aproveitamento || "")).toUpperCase()} className={B1_FIELD_CTL_CLS} />
            ) : (
              <B1Select
                aria-label={t("inventory.aproveitamento", "Aproveitamento")}
                value={formData.aproveitamento}
                onChange={(e) => handleChange("aproveitamento", e.target.value)}
                className={B1_FIELD_CTL_CLS}
                semOpcaoVazia
                maiusculas
              >
                {APROVEITAMENTO.map((tipo) => (
                  <option key={tipo} value={tipo}>
                    {mostrarGravado(tipo)}
                  </option>
                ))}
              </B1Select>
            )}
          </B1Field>

          {usoExploraArea(formData.tipo_cultura) ? (
            <>
              {/* MODELO BASE1 DO CELULAR (D-PROD-593): no celular, o título interno do cartão. */}
              <B1TituloInterno
                titulo={t("inventory.parametrosDoPastoOpcionalVazioUsaOs", "Parâmetros do pasto (opcional — vazio usa os da cultura)")}
                testId="parametros-do-pasto-titulo"
                noComputador={
                  <div className="col-span-12 pt-1 text-xs font-semibold text-[var(--ds-texto-2)]" data-testid="parametros-do-pasto-titulo">
                    {t("inventory.parametrosDoPastoOpcionalVazioUsaOs", "Parâmetros do pasto (opcional — vazio usa os da cultura)")}
                  </div>
                }
              />
              <B1Field
                label={t("inventory.alturaDeEntradaCm", "Altura de entrada (cm)")}
                span={larg(4)}
                hasValue={String(formData.altura_entrada_cm ?? "").trim() !== ""}
                locked={readOnly}
                error={erroParametro("altura_entrada_cm")}
                dica={culturaEscolhida?.altura_entrada_cm != null ? t("inventory.daCulturaCm2", "Da cultura: {{altura_entrada_cm}} cm", { altura_entrada_cm: formatarAlturaCm(culturaEscolhida.altura_entrada_cm) }) : undefined}
              >
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={t("inventory.alturaDeEntradaDoPastoCm", "Altura de entrada do pasto (cm)")}
                  value={formData.altura_entrada_cm}
                  onChange={(e) => handleChange("altura_entrada_cm", e.target.value)}
                  placeholder={culturaEscolhida?.altura_entrada_cm != null ? formatarAlturaCm(culturaEscolhida.altura_entrada_cm) : ""}
                  maxLength={8}
                  className={`${B1_FIELD_CTL_CLS} tabular-nums`}
                  readOnly={readOnly}
                />
              </B1Field>
              <B1Field
                label={t("inventory.alturaDeSaidaCm", "Altura de saída (cm)")}
                span={larg(4)}
                hasValue={String(formData.altura_saida_cm ?? "").trim() !== ""}
                locked={readOnly}
                error={erroParametro("altura_saida_cm", t("inventory.menorQueAEntrada", "Menor que a entrada"))}
                dica={culturaEscolhida?.altura_saida_cm != null ? t("inventory.daCulturaCm", "Da cultura: {{altura_saida_cm}} cm", { altura_saida_cm: formatarAlturaCm(culturaEscolhida.altura_saida_cm) }) : undefined}
              >
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={t("inventory.alturaDeSaidaDoPastoCm", "Altura de saída do pasto (cm)")}
                  value={formData.altura_saida_cm}
                  onChange={(e) => handleChange("altura_saida_cm", e.target.value)}
                  placeholder={culturaEscolhida?.altura_saida_cm != null ? formatarAlturaCm(culturaEscolhida.altura_saida_cm) : ""}
                  maxLength={8}
                  className={`${B1_FIELD_CTL_CLS} tabular-nums`}
                  readOnly={readOnly}
                />
              </B1Field>
              <B1Field
                label={t("inventory.diasDeDescanso", "Dias de descanso")}
                span={larg(4)}
                hasValue={String(formData.dias_descanso ?? "").trim() !== ""}
                locked={readOnly}
                error={erroParametro("dias_descanso", "De 1 a 365")}
                dica={culturaEscolhida?.dias_descanso != null ? t("inventory.daCulturaDias", "Da cultura: {{dias_descanso}} dias", { dias_descanso: culturaEscolhida.dias_descanso }) : undefined}
              >
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label={t("inventory.diasDeDescansoDoPasto", "Dias de descanso do pasto")}
                  value={formData.dias_descanso}
                  onChange={(e) => handleChange("dias_descanso", e.target.value)}
                  placeholder={culturaEscolhida?.dias_descanso != null ? String(culturaEscolhida.dias_descanso) : ""}
                  maxLength={3}
                  className={`${B1_FIELD_CTL_CLS} tabular-nums`}
                  readOnly={readOnly}
                />
              </B1Field>
            </>
          ) : null}
        </>
      )}

      <B1Field label={t("inventory.corNoMapa", "Cor no mapa")} span={larg(4)} hasValue={Boolean(formData.cor)} locked={readOnly}>
        <div className="flex w-full min-w-0 items-center gap-2">
          <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-full border border-[var(--ds-borda)]" style={{ backgroundColor: formData.cor }} />
          {readOnly ? (
            <input
              type="text"
              readOnly
              value={String(CORES_DISPONIVEIS.find((c) => c.cor === formData.cor)?.nome || "").toUpperCase()}
              className={B1_FIELD_CTL_CLS}
            />
          ) : (
            <B1Select
              aria-label={t("inventory.corNoMapa", "Cor no mapa")}
              value={formData.cor}
              onChange={(e) => handleChange("cor", e.target.value)}
              className={B1_FIELD_CTL_CLS}
              semOpcaoVazia
              maiusculas
            >
              {CORES_DISPONIVEIS.map((c) => (
                <option key={c.cor} value={c.cor}>
                  {c.nome}
                </option>
              ))}
            </B1Select>
          )}
        </div>
      </B1Field>

      <B1Field label={t("inventory.observacao", "Observação")} span={12} hasValue={Boolean(formData.observacoes)} locked={readOnly}>
        <textarea
          value={formData.observacoes}
          onChange={(e) => handleChange("observacoes", e.target.value)}
          className={`${B1_FIELD_CTL_CLS} uppercase min-h-[3rem] resize-y`}
          rows={2}
          readOnly={readOnly}
        />
      </B1Field>

      {registro ? null : (
        <div className="col-span-12">
          <CadastroFormActions onCancel={onCancel} submitLabel={t("common.salvar", "Salvar")} isSubmitting={createAreaMutation.isPending} />
        </div>
      )}
    </form>
  );
}