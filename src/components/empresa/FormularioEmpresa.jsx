import React, { useRef, useState } from "react";
import { Upload, X } from "lucide-react";
import { projetarPayloadEmpresa } from "@/services/empresaWritePayload";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";
import Base1PanelTabs from "@/components/cadastro/base1/Base1PanelTabs";
import { MgSelect, PillBtn } from "@/components/cadastro/base1/Base1Ui";
import { enviarArquivo } from "@/services/arquivoService";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { notifyWarning } from "@/lib/maikeNotify";
import { toast } from "sonner";

import { B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { fusosDeOutrosPaises } from "@/lib/regional/fusos";
import { t } from "@/lib/i18n";
export const FORMULARIO_EMPRESA_ID = "formulario-empresa-base1";

const ESTADOS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG",
  "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
];

const TIPO_OPTIONS = [
  { value: "Física", get label() { return t("inventory.pessoaFisica", "Pessoa Física"); } },
  { value: "Jurídica", get label() { return t("inventory.pessoaJuridica", "Pessoa Jurídica"); } },
];

const UF_OPTIONS = ESTADOS.map((uf) => ({ value: uf, label: uf }));

/**
 * D-PROD-122: fuso IANA da fazenda — define o "hoje" dos manejos do rebanho.
 * Escolha explícita do usuário (nunca inferido da UF). Brasil sem horário de verão.
 */
export const FUSOS_BRASIL = Object.freeze([
  { value: "America/Noronha", get label() { return t("inventory.utc2FernandoDeNoronha", "UTC−2 · Fernando de Noronha"); } },
  { value: "America/Sao_Paulo", get label() { return t("inventory.utc3SaoPauloBrasiliaSulSudeste", "UTC−3 · São Paulo / Brasília (Sul, Sudeste, GO, DF)"); } },
  { value: "America/Bahia", get label() { return t("inventory.utc3Bahia", "UTC−3 · Bahia"); } },
  { value: "America/Fortaleza", get label() { return t("inventory.utc3FortalezaCeRnPbPi", "UTC−3 · Fortaleza (CE, RN, PB, PI, MA)"); } },
  { value: "America/Recife", get label() { return t("inventory.utc3RecifePe", "UTC−3 · Recife (PE)"); } },
  { value: "America/Maceio", get label() { return t("inventory.utc3MaceioAlSe", "UTC−3 · Maceió (AL, SE)"); } },
  { value: "America/Belem", get label() { return t("inventory.utc3BelemPaLesteAp", "UTC−3 · Belém (PA leste, AP)"); } },
  { value: "America/Santarem", get label() { return t("inventory.utc3SantaremPaOeste", "UTC−3 · Santarém (PA oeste)"); } },
  { value: "America/Araguaina", get label() { return t("inventory.utc3AraguainaTo", "UTC−3 · Araguaína (TO)"); } },
  { value: "America/Cuiaba", get label() { return t("inventory.utc4CuiabaMt", "UTC−4 · Cuiabá (MT)"); } },
  { value: "America/Campo_Grande", get label() { return t("inventory.utc4CampoGrandeMs", "UTC−4 · Campo Grande (MS)"); } },
  { value: "America/Porto_Velho", get label() { return t("inventory.utc4PortoVelhoRo", "UTC−4 · Porto Velho (RO)"); } },
  { value: "America/Boa_Vista", get label() { return t("inventory.utc4BoaVistaRr", "UTC−4 · Boa Vista (RR)"); } },
  { value: "America/Manaus", get label() { return t("inventory.utc4ManausAm", "UTC−4 · Manaus (AM)"); } },
  { value: "America/Eirunepe", get label() { return t("inventory.utc5EirunepeAmOeste", "UTC−5 · Eirunepé (AM oeste)"); } },
  { value: "America/Rio_Branco", get label() { return t("inventory.utc5RioBrancoAc", "UTC−5 · Rio Branco (AC)"); } },
]);

const opcoesDeFuso = (atual) => {
  // D-PROD-711: os do Brasil primeiro, como sempre; depois os dos outros países.
  const base = [{ value: "", label: t("inventory.naoConfigurado", "Não configurado") }, ...FUSOS_BRASIL, ...fusosDeOutrosPaises()];
  return atual && !base.some((f) => f.value === atual) ? [...base, { value: atual, label: atual }] : base;
};

const PANEL_TABS = [
  { id: "documentos", get label() { return t("inventory.documentos", "Documentos"); } },
  { id: "contato", get label() { return t("inventory.contatoEEndereco", "Contato e endereço"); } },
  { id: "outros", get label() { return t("inventory.observacoesELogotipo", "Observações e logotipo"); } },
];

const emptyForm = () => ({
  apelido: "",
  nome: "",
  tipo_pessoa: "Jurídica",
  cpf: "",
  rg: "",
  cnpj: "",
  inscricao_estadual: "",
  telefone: "",
  email: "",
  endereco: "",
  cidade: "",
  estado: "MT",
  cep: "",
  observacoes: "",
  logotipo_url: "",
  fuso_horario: "",
});

function mapInitialToForm(initialData) {
  if (!initialData) return emptyForm();
  return {
    apelido: initialData.apelido ?? "",
    nome: initialData.nome ?? "",
    tipo_pessoa: initialData.tipo_pessoa ?? "Jurídica",
    cpf: initialData.cpf ?? "",
    rg: initialData.rg ?? "",
    cnpj: initialData.cnpj ?? "",
    inscricao_estadual: initialData.inscricao_estadual ?? "",
    telefone: initialData.telefone ?? "",
    email: initialData.email ?? "",
    endereco: initialData.endereco ?? "",
    cidade: initialData.cidade ?? "",
    // Empresa gravada sem estado continua sem: o "MT" é só a sugestão da ficha nova.
    estado: initialData.estado ?? "",
    cep: initialData.cep ?? "",
    observacoes: initialData.observacoes ?? "",
    logotipo_url: initialData.logotipo_url ?? "",
    fuso_horario: initialData.fuso_horario ?? "",
  };
}

export default function FormularioEmpresa({
  onSubmit,
  onCancel,
  initialData,
  isEditing = false,
  variant = "standalone",
  toolbarActions = false,
  isSubmitting = false,
  readOnly = false,
  onSalvarFuso,
}) {
  const embedded = variant === "embedded";
  const isExistingRecord = Boolean(initialData?.id);
  const [activePanel, setActivePanel] = useState("documentos");
  const [formData, setFormData] = useState(() => mapInitialToForm(initialData));
  const [invalidFields, setInvalidFields] = useState([]);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [motivoFuso, setMotivoFuso] = useState("");
  const [salvandoFuso, setSalvandoFuso] = useState(false);
  const fusoInicial = initialData?.fuso_horario ?? "";
  const fusoAlterado = isExistingRecord && formData.fuso_horario !== fusoInicial && Boolean(formData.fuso_horario);
  const fusoExigeMotivo = fusoAlterado && Boolean(fusoInicial);
  const enviando = useRef(false);
  /** @returns {Promise<boolean>} o fuso foi gravado */
  const salvarFuso = async () => {
    if (!onSalvarFuso || !fusoAlterado || salvandoFuso) return false;
    if (fusoExigeMotivo && motivoFuso.trim().length < 3) {
      setActivePanel("contato");
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.informeOMotivoDaTrocaDoFuso", "Informe o motivo da troca do fuso horário."));
      return false;
    }
    setSalvandoFuso(true);
    try {
      const gravou = await onSalvarFuso({ fuso_horario: formData.fuso_horario, ...(fusoExigeMotivo ? { motivo: motivoFuso.trim() } : {}) });
      if (gravou === false) return false;
      setMotivoFuso("");
      return true;
    } finally {
      setSalvandoFuso(false);
    }
  };
  const logoInputRef = useRef(/** @type {HTMLInputElement|null} */ (null));

  const handleChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    setInvalidFields((prev) => prev.filter((f) => f !== field));
  };

  const numeroLabel = () => {
    if (isExistingRecord && initialData?.numero_empresa > 0) {
      return String(initialData.numero_empresa);
    }
    if (
      initialData?._isOffline ||
      String(initialData?.id || "").startsWith("offline_")
    ) {
      return t("inventory.atribuidoAposSincronizar", "Atribuído após sincronizar");
    }
    return t("inventory.automaticoAoSalvar", "Automático ao salvar");
  };

  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || readOnly) return;
    setUploadingLogo(true);
    try {
      const file_url = await enviarArquivo(file);
      handleChange("logotipo_url", file_url);
      toast.success(t("inventory.logotipoEnviadoComSucesso", "Logotipo enviado com sucesso!"));
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("inventory.naoFoiPossivelEnviarOLogotipo", "Não foi possível enviar o logotipo.")));
    } finally {
      setUploadingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = "";
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (readOnly || enviando.current) return;
    if (!formData.apelido?.trim() || !formData.nome?.trim()) {
      const missing = [];
      if (!formData.apelido?.trim()) missing.push("apelido");
      if (!formData.nome?.trim()) missing.push("nome");
      setInvalidFields(missing);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.preenchaApelidoENomeRazaoSocial", "Preencha Apelido e Nome/Razão Social."));
      return;
    }
    const dataToSubmit = projetarPayloadEmpresa({
      ...formData,
      apelido: formData.apelido.toUpperCase(),
      nome: formData.nome.toUpperCase(),
      cpf: formData.cpf?.toUpperCase(),
      rg: formData.rg?.toUpperCase(),
      cnpj: formData.cnpj?.toUpperCase(),
      inscricao_estadual: formData.inscricao_estadual?.toUpperCase(),
      telefone: formData.telefone?.toUpperCase(),
      email: formData.email?.toLowerCase(),
      endereco: formData.endereco?.toUpperCase(),
      cidade: formData.cidade?.toUpperCase(),
      estado: formData.estado?.toUpperCase(),
      cep: formData.cep?.toUpperCase(),
      observacoes: formData.observacoes?.toUpperCase(),
    }, { criacao: !isExistingRecord });
    // O fuso muda por rota própria: o Salvar da ficha grava os dois, ou devolve o campo ao que está gravado.
    if (salvandoFuso) {
      // O "Salvar fuso" já está a caminho.
    } else if (fusoAlterado && onSalvarFuso) {
      enviando.current = true;
      const gravou = await salvarFuso().finally(() => {
        enviando.current = false;
      });
      if (!gravou) return;
    } else if (isExistingRecord && formData.fuso_horario !== fusoInicial) {
      if (fusoAlterado) {
        notifyWarning(t("common.atencao", "Atenção"), t("inventory.fusoNaoMudouSoOAdministrador", "O fuso horário continua o mesmo: só o administrador altera."));
      }
      setFormData((prev) => ({ ...prev, fuso_horario: fusoInicial }));
    }
    onSubmit(dataToSubmit);
  };

  const renderDocumentos = () => (
    <div className="mg-b1-form-grid col-span-12 grid grid-cols-12 gap-x-3 gap-y-2">
      {readOnly && isExistingRecord ? (
        <B1Field label={t("inventory.nDaEmpresa", "Nº da Empresa")} span={3} hasValue locked disabled>
          <input type="text" readOnly value={numeroLabel()} className={`${B1_FIELD_CTL_CLS} bg-[color:var(--ds-superficie-2)]`} />
        </B1Field>
      ) : null}
      <B1Field
        label={t("inventory.apelido", "Apelido")}
        required
        span={3}
        hasValue={Boolean(formData.apelido?.trim())}
        locked={readOnly}
        disabled={readOnly}
        error={invalidFields.includes("apelido") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
      >
        <input
          type="text"
          value={formData.apelido}
          onChange={(e) => handleChange("apelido", e.target.value)}
          placeholder={t("inventory.fazendaPalmital", "Fazenda Palmital")}
          className={`${B1_FIELD_CTL_CLS} uppercase`}
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field
        label={t("inventory.nomeRazaoSocial", "Nome/Razão Social")}
        required
        span={4}
        hasValue={Boolean(formData.nome?.trim())}
        locked={readOnly}
        disabled={readOnly}
        error={invalidFields.includes("nome") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
      >
        <input
          type="text"
          value={formData.nome}
          onChange={(e) => handleChange("nome", e.target.value)}
          placeholder={t("inventory.nomeCompleto", "Nome completo")}
          className={`${B1_FIELD_CTL_CLS} uppercase`}
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field
        label={t("inventory.tipo", "Tipo")}
        required
        span={2}
        hasValue={Boolean(formData.tipo_pessoa)}
        locked={readOnly}
        disabled={readOnly}
      >
        <MgSelect
          value={formData.tipo_pessoa}
          onChange={readOnly ? () => {} : (v) => handleChange("tipo_pessoa", v)}
          options={TIPO_OPTIONS}
          disabled={readOnly}
          ariaLabel={t("inventory.tipoDePessoa", "Tipo de pessoa")}
        />
      </B1Field>
      {formData.tipo_pessoa === "Física" ? (
        <>
          <B1Field
            label="CPF"
            span={4}
            hasValue={Boolean(formData.cpf?.trim())}
            locked={readOnly}
            disabled={readOnly}
          >
            <input
              type="text"
              value={formData.cpf}
              onChange={(e) => handleChange("cpf", e.target.value)}
              placeholder="000.000.000-00"
              className={B1_FIELD_CTL_CLS}
              readOnly={readOnly}
            />
          </B1Field>
          <B1Field
            label={t("inventory.rg", "RG")}
            span={8}
            hasValue={Boolean(formData.rg?.trim())}
            locked={readOnly}
            disabled={readOnly}
          >
            <input
              type="text"
              value={formData.rg}
              onChange={(e) => handleChange("rg", e.target.value)}
              placeholder="00.000.000-0"
              className={B1_FIELD_CTL_CLS}
              readOnly={readOnly}
            />
          </B1Field>
        </>
      ) : (
        <>
          <B1Field
            label="CNPJ"
            span={4}
            hasValue={Boolean(formData.cnpj?.trim())}
            locked={readOnly}
            disabled={readOnly}
          >
            <input
              type="text"
              value={formData.cnpj}
              onChange={(e) => handleChange("cnpj", e.target.value)}
              placeholder="00.000.000/0000-00"
              className={B1_FIELD_CTL_CLS}
              readOnly={readOnly}
            />
          </B1Field>
          <B1Field
            label={t("inventory.inscricaoEstadual", "Inscrição Estadual")}
            span={8}
            hasValue={Boolean(formData.inscricao_estadual?.trim())}
            locked={readOnly}
            disabled={readOnly}
          >
            <input
              type="text"
              value={formData.inscricao_estadual}
              onChange={(e) => handleChange("inscricao_estadual", e.target.value)}
              placeholder="000.000.000.000"
              className={B1_FIELD_CTL_CLS}
              readOnly={readOnly}
            />
          </B1Field>
        </>
      )}
    </div>
  );

  const renderContato = () => (
    <div className="mg-b1-form-grid col-span-12 grid grid-cols-12 gap-x-3 gap-y-2">
      <B1Field
        label={t("inventory.telefone", "Telefone")}
        span={4}
        hasValue={Boolean(formData.telefone?.trim())}
        locked={readOnly}
        disabled={readOnly}
      >
        <input
          type="text"
          value={formData.telefone}
          onChange={(e) => handleChange("telefone", e.target.value)}
          placeholder="(00) 00000-0000"
          className={B1_FIELD_CTL_CLS}
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field
        label={t("inventory.eMail", "E-mail")}
        span={8}
        hasValue={Boolean(formData.email?.trim())}
        locked={readOnly}
        disabled={readOnly}
      >
        <input
          type="email"
          value={formData.email}
          onChange={(e) => handleChange("email", e.target.value)}
          placeholder={t("inventory.exemploEmailCom", "exemplo@email.com")}
          className={B1_FIELD_CTL_CLS}
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field
        label={t("inventory.enderecoCompleto", "Endereço completo")}
        span={12}
        hasValue={Boolean(formData.endereco?.trim())}
        locked={readOnly}
        disabled={readOnly}
      >
        <input
          type="text"
          value={formData.endereco}
          onChange={(e) => handleChange("endereco", e.target.value)}
          placeholder={t("inventory.ruaNumeroBairro", "Rua, número, bairro")}
          className={`${B1_FIELD_CTL_CLS} uppercase`}
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field
        label={t("inventory.cidade", "Cidade")}
        span={4}
        hasValue={Boolean(formData.cidade?.trim())}
        locked={readOnly}
        disabled={readOnly}
      >
        <input
          type="text"
          value={formData.cidade}
          onChange={(e) => handleChange("cidade", e.target.value)}
          placeholder={t("inventory.cidade", "Cidade")}
          className={`${B1_FIELD_CTL_CLS} uppercase`}
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field label={t("inventory.estadoUf", "Estado/UF")} span={4} hasValue={Boolean(formData.estado)} locked={readOnly} disabled={readOnly}>
        <MgSelect
          value={formData.estado}
          onChange={readOnly ? () => {} : (v) => handleChange("estado", v)}
          options={UF_OPTIONS}
          disabled={readOnly}
          ariaLabel={t("inventory.estado", "Estado")}
        />
      </B1Field>
      <B1Field
        label={t("inventory.cep", "CEP")}
        span={4}
        hasValue={Boolean(formData.cep?.trim())}
        locked={readOnly}
        disabled={readOnly}
      >
        <input
          type="text"
          value={formData.cep}
          onChange={(e) => handleChange("cep", e.target.value)}
          placeholder="00000-000"
          className={B1_FIELD_CTL_CLS}
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field
        label={t("inventory.fusoHorarioDaFazenda", "Fuso horário da fazenda")}
        span={isExistingRecord ? 8 : 12}
        hasValue={Boolean(formData.fuso_horario)}
        locked={readOnly}
        disabled={readOnly}
      >
        <MgSelect
          value={formData.fuso_horario}
          onChange={readOnly ? () => {} : (v) => handleChange("fuso_horario", v)}
          options={opcoesDeFuso(formData.fuso_horario)}
          disabled={readOnly}
          ariaLabel={t("inventory.fusoHorarioDaFazenda", "Fuso horário da fazenda")}
        />
      </B1Field>
      {isExistingRecord && !readOnly ? (
        <div className="col-span-12 sm:col-span-4 flex flex-col gap-2" data-testid="empresa-fuso-acoes">
          {fusoExigeMotivo ? (
            <input
              type="text"
              value={motivoFuso}
              onChange={(e) => setMotivoFuso(e.target.value)}
              placeholder={t("inventory.motivoDaTrocaDoFuso", "Motivo da troca do fuso")}
              aria-label={t("inventory.motivoDaTrocaDoFuso", "Motivo da troca do fuso")}
              maxLength={500}
              className={B1_FIELD_CTL_CLS}
            />
          ) : null}
          <PillBtn type="button" onClick={salvarFuso} disabled={!fusoAlterado || salvandoFuso || !onSalvarFuso}>
            {salvandoFuso ? t("inventory.salvandoFuso", "Salvando fuso…") : t("inventory.salvarFuso", "Salvar fuso")}
          </PillBtn>
        </div>
      ) : null}
      <B1TextoDeApoio classeNoComputador="col-span-12 text-xs text-[color:var(--ds-texto-2)]">
        {t("inventory.oFusoDefineOHojeDaFazenda", "O fuso define o \"hoje\" da fazenda: manejos com data posterior a hoje são recusados. Sem fuso, novos manejos ficam bloqueados.")}
        {isExistingRecord ? t("inventory.soOAdministradorAlteraATrocaFica", " Só o administrador altera; a troca fica registrada.") : ""}
      </B1TextoDeApoio>
    </div>
  );

  const renderOutros = () => (
    <div className="mg-b1-form-grid col-span-12 grid grid-cols-12 gap-x-3 gap-y-2">
      <B1Field
        label={t("common.observacoes", "Observações")}
        span={12}
        hasValue={Boolean(formData.observacoes?.trim())}
        locked={readOnly}
        disabled={readOnly}
      >
        <textarea
          value={formData.observacoes}
          onChange={(e) => handleChange("observacoes", e.target.value)}
          placeholder={t("inventory.observacoesGerais", "Observações gerais…")}
          rows={3}
          className={`${B1_FIELD_CTL_CLS} min-h-[72px] resize-y uppercase`}
          readOnly={readOnly}
        />
      </B1Field>
      <div className="col-span-12">
        <span className="text-[11px] font-medium text-[color:var(--ds-texto-2)]">{t("inventory.logotipo", "Logotipo")}</span>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          {formData.logotipo_url ? (
            <img
              src={formData.logotipo_url}
              alt={t("inventory.logotipo", "Logotipo")}
              className="h-16 max-w-[160px] object-contain border rounded p-1 bg-white"
            />
          ) : null}
          <input
            ref={logoInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleLogoUpload}
            disabled={readOnly || uploadingLogo}
          />
          {!readOnly ? (
            <>
              <PillBtn
                type="button"
                tone="gray"
                disabled={uploadingLogo}
                onClick={() => logoInputRef.current?.click()}
              >
                <Upload className="h-4 w-4" aria-hidden />
                {uploadingLogo ? t("inventory.enviando", "Enviando…") : formData.logotipo_url ? t("inventory.alterar", "Alterar") : t("inventory.enviar", "Enviar")}
              </PillBtn>
              {formData.logotipo_url ? (
                <PillBtn
                  type="button"
                  tone="gray"
                  disabled={uploadingLogo}
                  onClick={() => handleChange("logotipo_url", "")}
                >
                  <X className="h-4 w-4" aria-hidden />
                  {t("common.remover", "Remover")}
                </PillBtn>
              ) : null}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );

  const formBody = (
    <form
      id={FORMULARIO_EMPRESA_ID}
      onSubmit={handleSubmit}
      className="b1 mg-b1-form-grid w-full min-h-0 grid grid-cols-12 gap-x-3 gap-y-2"
      noValidate
      data-testid="b1-form-empresa"
      data-densidade={DENSIDADE_BASE1}
    >
      <div className="col-span-12">
        <Base1PanelTabs
          tabs={PANEL_TABS}
          value={activePanel}
          onChange={setActivePanel}
          preferenceKey="empresa_form_panels_v1"
          animationKey={initialData?.id ?? "nova"}
          renderPanel={(panelId) => {
            if (panelId === "documentos") return renderDocumentos();
            if (panelId === "contato") return renderContato();
            return renderOutros();
          }}
        />
      </div>

      {!toolbarActions ? (
        <div className="col-span-12">
          <CadastroFormActions
            onCancel={onCancel}
            submitLabel={isExistingRecord ? t("common.atualizar", "Atualizar") : t("common.salvar", "Salvar")}
            isSubmitting={isSubmitting || uploadingLogo}
          />
        </div>
      ) : null}
    </form>
  );

  return (
    <CadastroFormShell
      embedded={embedded}
      title={isExistingRecord ? t("inventory.editarEmpresa", "Editar Empresa") : t("inventory.novaEmpresa", "Nova Empresa")}
    >
      <div className={embedded ? "mg-b1-record-form" : undefined}>{formBody}</div>
    </CadastroFormShell>
  );
}
