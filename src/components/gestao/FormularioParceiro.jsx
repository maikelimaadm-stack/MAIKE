import React, { useMemo, useRef, useState } from "react";
import B1Field, { DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import { B1ChaveRow } from "@/components/cadastro/base1/Base1Ui";
import Base1PanelTabs from "@/components/cadastro/base1/Base1PanelTabs";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import { notifyWarning } from "@/lib/maikeNotify";
import { LIMITES, lerNumeroLocal, paraTextoDeEdicao } from "@/lib/dinheiroDecimal";
import { CAMPOS_FUNCIONARIO_PARCEIRO, PAPEIS_PARCEIRO, PAPEL_FUNCIONARIO, TIPOS_FUNCIONARIO } from "@/services/parceiroService";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoNumero } from "@/components/financeiroGestao/CamposLancamento";
import { CampoTextoLongo } from "@/components/patrimonio/PatrimonioFormParts";
import { UFS } from "@/lib/patrimonioDominio";
import { simboloDaEmpresa } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

export const FORMULARIO_PARCEIRO_ID = "formulario-parceiro-base1";

const TIPOS_PESSOA = [
  { value: "Física", get label() { return t("inventory.pessoaFisica2", "Pessoa física"); } },
  { value: "Jurídica", get label() { return t("inventory.pessoaJuridica2", "Pessoa jurídica"); } },
];

const LOCALE = undefined; // D-PROD-711: sem formato fixo, vale o da empresa aberta

/** As UFs como opções do Estado; um valor gravado fora da lista (cadastro antigo) entra no fim para não sumir. @param {string} atual */
const opcoesUf = (atual) => {
  const lista = UFS.map((uf) => ({ value: uf, label: uf }));
  return atual && !UFS.includes(atual) ? [...lista, { value: atual, label: atual }] : lista;
};
/** O decimal da API (custo do funcionário): até 10 inteiros e 4 casas, não negativo. */
const LIMITES_CUSTO = LIMITES.QUANTIDADE;

/**
 * Custo digitado no formato local → texto canônico (`null` = vazio).
 * @param {string} texto
 * @returns {{ valor: string|null, erro: string|null }}
 */
const lerCusto = (texto) => {
  const digitado = String(texto ?? "").trim();
  if (!digitado) return { valor: null, erro: null };
  const lida = lerNumeroLocal(digitado, LOCALE, LIMITES_CUSTO);
  if (lida.ok) return { valor: /** @type {string} */ (lida.valor), erro: null };
  if (lida.motivo === "casas") return { valor: null, erro: t("inventory.useNoMaximoCasasDecimais", "Use no máximo {{casas}} casas decimais.", { casas: LIMITES_CUSTO.casas }) };
  if (lida.motivo === "limite") return { valor: null, erro: t("inventory.valorAcimaDoLimitePermitido", "Valor acima do limite permitido.") };
  return { valor: null, erro: t("inventory.valorInvalidoUseOFormato1234", "Valor inválido: use o formato 1.234,56 (sem sinal).") };
};

const formInicial = (d) => ({
  tipo_pessoa: d?.tipo_pessoa || "Jurídica",
  nome: d?.nome || "",
  razao_social: d?.razao_social || "",
  cpf: d?.cpf || "",
  cnpj: d?.cnpj || "",
  rg: d?.rg || "",
  data_nascimento: d?.data_nascimento || "",
  inscricao_estadual: d?.inscricao_estadual || "",
  nome_responsavel: d?.nome_responsavel || "",
  telefone: d?.telefone || "",
  email: d?.email || "",
  endereco: d?.endereco || "",
  cidade: d?.cidade || "",
  estado: d?.estado || "",
  cep: d?.cep || "",
  observacoes: d?.observacoes || "",
  papeis: Array.isArray(d?.papeis) ? [...d.papeis] : [],
  ativo: d?.ativo !== false,
  // D-PROD-208: dados do papel funcionário (só aparecem e só vão com o papel marcado).
  funcionario_tipo: d?.funcionario_tipo || "",
  funcionario_cargo: d?.funcionario_cargo || "",
  funcionario_custo_hora: paraTextoDeEdicao(d?.funcionario_custo_hora, LOCALE, { casasMax: LIMITES_CUSTO.casas }),
  funcionario_custo_diaria: paraTextoDeEdicao(d?.funcionario_custo_diaria, LOCALE, { casasMax: LIMITES_CUSTO.casas }),
});

/**
 * Formulário de Parceiro (D-PROD-146): seções Identificação, Papéis, Contato,
 * Endereço, Observações e Situação. Entrega o formulário inteiro; quem grava
 * calcula só o que mudou (PATCH mínimo). Com o papel Funcionário (D-PROD-208),
 * a seção Funcionário: tipo (obrigatório), cargo, custo por hora e por diária.
 *
 * @param {{ onSubmit: (dados: object) => void, initialData?: any, readOnly?: boolean, variant?: string, hoje?: string, mais?: import("@/components/makStudio/maisCampos").MaisCamposDoCadastro|null }} props `mais`: os campos criados no MAK Studio (D-PROD-774)
 */
export default function FormularioParceiro({ onSubmit, initialData = null, readOnly = false, variant = "embedded", hoje = undefined, mais = null }) {
  const maisRef = useRef(/** @type {import("@/components/makStudio/maisCampos").ControleDoBloco|null} */ (null));
  const [form, setForm] = useState(() => formInicial(initialData));
  const [invalidos, setInvalidos] = useState(/** @type {string[]} */ ([]));
  const fisica = form.tipo_pessoa === "Física";
  const funcionario = form.papeis.includes(PAPEL_FUNCIONARIO);
  const [errosCusto, setErrosCusto] = useState(/** @type {Record<string, string>} */ ({}));
  const legados = Array.isArray(initialData?.tipos_legados) ? initialData.tipos_legados : [];

  const set = (campo, valor) => {
    setForm((prev) => ({ ...prev, [campo]: valor }));
    setInvalidos((prev) => prev.filter((c) => c !== campo));
    setErrosCusto((prev) => (prev[campo] ? Object.fromEntries(Object.entries(prev).filter(([k]) => k !== campo)) : prev));
  };

  /** @param {string[]} proximos papéis marcados, na ordem da lista */
  const definirPapeis = (proximos) => {
    if (readOnly) return;
    setForm((prev) => ({ ...prev, papeis: proximos }));
    setInvalidos((prev) => prev.filter((c) => c !== "papeis"));
  };

  const enviar = (e) => {
    e.preventDefault();
    if (readOnly) return;
    const faltando = [];
    if (!form.nome.trim()) faltando.push("nome");
    if (!form.tipo_pessoa) faltando.push("tipo_pessoa");
    // B4/R2: parceiro novo precisa de ao menos um papel (a API exige). Legado
    // sem papel (`tipos=[]`) segue editável enquanto ninguém mexe nos papéis.
    const papeisOriginais = Array.isArray(initialData?.papeis) ? initialData.papeis : [];
    const exigePapel = !initialData?.id || papeisOriginais.length > 0;
    if (exigePapel && !form.papeis.length) faltando.push("papeis");
    if (funcionario && !form.funcionario_tipo) faltando.push("funcionario_tipo");
    if (faltando.length) {
      setInvalidos(faltando);
      /** @type {Record<string, string>} */
      const rotulos = { papeis: t("inventory.papeisAoMenosUm", "Papéis (ao menos um)"), nome: t("common.nome", "Nome"), tipo_pessoa: t("inventory.tipoDePessoa", "Tipo de pessoa"), funcionario_tipo: t("inventory.tipoDoFuncionario", "Tipo do funcionário") };
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.preenchaOCampoObrigatorio2", "Preencha o campo obrigatório: {{faltando}}.", { faltando: faltando.map((c) => rotulos[c]).join(", ") }));
      return;
    }
    const hora = lerCusto(funcionario ? form.funcionario_custo_hora : "");
    const diaria = lerCusto(funcionario ? form.funcionario_custo_diaria : "");
    // D-PROD-567: data de nascimento não pode ser futura (hoje da fazenda).
    if (fisica && hoje && form.data_nascimento && form.data_nascimento > hoje) {
      setInvalidos(["data_nascimento"]);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.aDataDeNascimentoNaoPodeSer", "A data de nascimento não pode ser futura."));
      return;
    }
    if (hora.erro || diaria.erro) {
      setErrosCusto({ ...(hora.erro ? { funcionario_custo_hora: hora.erro } : {}), ...(diaria.erro ? { funcionario_custo_diaria: diaria.erro } : {}) });
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.confiraOsCustosDoFuncionario", "Confira os custos do funcionário."));
      return;
    }
    // O que falta nos campos criados já fica vermelho lá; o conjunto só vai no envio se algo mudou.
    const doStudio = maisRef.current ? maisRef.current.conferir() : {};
    if (!doStudio) {
      setAbaAtiva("mais");
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.reviseOsCamposDestacados", "Revise os campos destacados."));
      return;
    }
    const papeisOrdenados = PAPEIS_PARCEIRO.map((p) => p.id).filter((id) => form.papeis.includes(id));
    /** @type {Record<string, any>} */
    const dados = { ...form, nome: form.nome.trim().toUpperCase(), papeis: papeisOrdenados };
    // Campos que não pertencem ao tipo de pessoa não são enviados (nem apagados).
    if (fisica) {
      delete dados.razao_social;
      delete dados.cnpj;
      delete dados.inscricao_estadual;
    } else {
      delete dados.cpf;
      delete dados.rg;
      delete dados.data_nascimento;
    }
    if (dados.estado) dados.estado = String(dados.estado).trim().toUpperCase();
    // Sem o papel Funcionário os dados dele não vão (o servidor os limpa ao desmarcar o papel).
    if (funcionario) {
      dados.funcionario_cargo = form.funcionario_cargo.trim().toUpperCase() || null;
      dados.funcionario_custo_hora = hora.valor;
      dados.funcionario_custo_diaria = diaria.valor;
    } else {
      for (const campo of CAMPOS_FUNCIONARIO_PARCEIRO) delete dados[campo];
    }
    onSubmit({ ...dados, ...doStudio });
  };

  const [abaAtiva, setAbaAtiva] = useState("identificacao");

  const abas = useMemo(() => {
    const lista = [
      { id: "identificacao", label: t("inventory.identificacao", "Identificação") },
      { id: "papeis", label: t("inventory.papeis", "Papéis") },
    ];
    if (funcionario) lista.push({ id: "funcionario", label: t("inventory.funcionario", "Funcionário") });
    lista.push({ id: "contato", label: t("inventory.contato", "Contato") });
    lista.push({ id: "endereco", label: t("inventory.endereco", "Endereço") });
    lista.push({ id: "observacoes", label: t("common.observacoes", "Observações") });
    if (initialData?.id) lista.push({ id: "situacao", label: t("common.situacao", "Situação") });
    if (mais) lista.push({ id: "mais", label: t("studio.maisCampos", "Mais campos") });
    return lista.map((aba, i) => ({ ...aba, label: `${i + 1}. ${aba.label}` }));
  }, [funcionario, initialData?.id, mais]);

  const renderPainel = (panelId) => {
    if (panelId === "mais") return mais ? <mais.Bloco ref={maisRef} mais={mais} registro={initialData} editando={!readOnly} /> : null;
    if (panelId === "papeis") {
      return (
        <div className="mg-b1-form-grid w-full min-h-0">
          <B1Field label={t("inventory.papeisDoParceiro", "Papéis do parceiro")} span={12} hasValue={form.papeis.length > 0} disabled={readOnly} required={!initialData?.id || (Array.isArray(initialData?.papeis) && initialData.papeis.length > 0)}>
            <B1MultiSelecao
              rotulo={t("inventory.papeisDoParceiro", "Papéis do parceiro")}
              opcoes={PAPEIS_PARCEIRO.map((p) => ({ value: p.id, label: p.label }))}
              valor={form.papeis}
              onChange={definirPapeis}
              disabled={readOnly}
            />
          </B1Field>
          <div className="col-span-12">
            {invalidos.includes("papeis") ? (
              <p className="mt-1 text-[11px] text-[var(--ds-erro)]" role="alert" data-testid="parceiro-papeis-obrigatorio">
                {t("inventory.escolhaAoMenosUmPapelFornecedorCliente", "Escolha ao menos um papel (fornecedor, cliente, prestador de serviço, transportador, funcionário ou outros).")}
              </p>
            ) : null}
            {legados.length ? (
              <p className="mt-1 text-[11px] text-[var(--ds-texto-2)]" data-testid="parceiro-papeis-legados">
                {tn("inventory.papeisAntigosPreservados", "Papéis antigos preservados: {{legados}}", { legados: legados.join(", ") })}
              </p>
            ) : null}
          </div>
        </div>
      );
    }

    if (panelId === "funcionario") {
      return (
        <div className="mg-b1-form-grid w-full min-h-0">
          <CampoSelect
            label={t("inventory.tipoDoFuncionario", "Tipo do funcionário")}
            required
            span={4}
            value={form.funcionario_tipo}
            onChange={(v) => set("funcionario_tipo", v)}
            options={[...TIPOS_FUNCIONARIO]}
            readOnly={readOnly}
            error={invalidos.includes("funcionario_tipo") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
          />
          <CampoTexto label={t("inventory.cargo", "Cargo")} span={8} value={form.funcionario_cargo} onChange={(v) => set("funcionario_cargo", v)} readOnly={readOnly} maxLength={120} placeholder={t("inventory.exTratorista", "Ex.: Tratorista")} />
          <CampoNumero
            label={t("inventory.custoPorHora", "Custo por hora ({{valor}})", { valor: simboloDaEmpresa() })}
            value={form.funcionario_custo_hora}
            onChange={(v) => set("funcionario_custo_hora", v)}
            locale={LOCALE}
            limites={LIMITES_CUSTO}
            readOnly={readOnly}
            span={4}
            error={errosCusto.funcionario_custo_hora}
            testId="parceiro-funcionario-custo-hora"
          />
          <CampoNumero
            label={t("inventory.custoPorDiaria", "Custo por diária ({{valor}})", { valor: simboloDaEmpresa() })}
            value={form.funcionario_custo_diaria}
            onChange={(v) => set("funcionario_custo_diaria", v)}
            locale={LOCALE}
            limites={LIMITES_CUSTO}
            readOnly={readOnly}
            span={4}
            error={errosCusto.funcionario_custo_diaria}
            testId="parceiro-funcionario-custo-diaria"
          />
        </div>
      );
    }

    if (panelId === "contato") {
      return (
        <div className="mg-b1-form-grid w-full min-h-0">
          <CampoTexto label={t("inventory.telefone", "Telefone")} span={4} value={form.telefone} onChange={(v) => set("telefone", v)} readOnly={readOnly} inputMode="tel" maxLength={64} />
          <CampoTexto label={t("inventory.eMail", "E-mail")} span={4} type="email" keepCase value={form.email} onChange={(v) => set("email", v)} readOnly={readOnly} maxLength={255} />
          <CampoTexto label={t("inventory.responsavel", "Responsável")} span={4} value={form.nome_responsavel} onChange={(v) => set("nome_responsavel", v)} readOnly={readOnly} maxLength={255} />
        </div>
      );
    }

    if (panelId === "endereco") {
      return (
        <div className="mg-b1-form-grid w-full min-h-0">
          <CampoTexto label={t("inventory.endereco", "Endereço")} span={5} value={form.endereco} onChange={(v) => set("endereco", v)} readOnly={readOnly} maxLength={255} />
          <CampoTexto label={t("inventory.cidade", "Cidade")} span={3} value={form.cidade} onChange={(v) => set("cidade", v)} readOnly={readOnly} maxLength={128} />
          {/* D-PROD-568: Estado pela lista de UFs (lista do sistema no iPhone); um valor antigo fora da lista continua aparecendo. */}
          <CampoSelect label={t("inventory.estado", "Estado")} span={2} value={form.estado} onChange={(v) => set("estado", v)} readOnly={readOnly} placeholder="" options={opcoesUf(form.estado)} />
          <CampoTexto label={t("inventory.cep", "CEP")} span={2} value={form.cep} onChange={(v) => set("cep", v)} readOnly={readOnly} inputMode="numeric" maxLength={16} />
        </div>
      );
    }

    if (panelId === "observacoes") {
      return (
        <div className="mg-b1-form-grid w-full min-h-0">
          <CampoTextoLongo label={t("common.observacoes", "Observações")} span={12} value={form.observacoes} onChange={(v) => set("observacoes", v)} readOnly={readOnly} maxLength={2000} />
        </div>
      );
    }

    if (panelId === "situacao") {
      return (
        <div className="mg-b1-form-grid w-full min-h-0">
          <B1ChaveRow label={t("common.ativo", "Ativo")} span={6} checked={form.ativo} onChange={readOnly ? undefined : (v) => set("ativo", v)} disabled={readOnly} ariaLabel={t("inventory.parceiroAtivo", "Parceiro ativo")} />
        </div>
      );
    }

    return (
      <div className="mg-b1-form-grid w-full min-h-0">
        <CampoSelect label={t("inventory.tipoDePessoa", "Tipo de pessoa")} required span={4} value={form.tipo_pessoa} onChange={(v) => set("tipo_pessoa", v)} options={TIPOS_PESSOA} readOnly={readOnly} />
        <CampoTexto label={t("common.nome", "Nome")} required span={8} value={form.nome} onChange={(v) => set("nome", v)} readOnly={readOnly} maxLength={255} error={invalidos.includes("nome") ? t("inventory.obrigatorio", "Obrigatório") : undefined} placeholder={t("inventory.nomeDoParceiro", "Nome do parceiro")} />
        {fisica ? (
          <>
            <CampoTexto label="CPF" span={4} value={form.cpf} onChange={(v) => set("cpf", v)} readOnly={readOnly} inputMode="numeric" maxLength={32} />
            <CampoTexto label={t("inventory.rg", "RG")} span={4} value={form.rg} onChange={(v) => set("rg", v)} readOnly={readOnly} maxLength={32} />
            <CampoTexto
              label={t("inventory.dataDeNascimento", "Data de nascimento")}
              span={4}
              type="date"
              value={form.data_nascimento}
              onChange={(v) => set("data_nascimento", v)}
              readOnly={readOnly}
              max={hoje}
              error={invalidos.includes("data_nascimento") ? t("inventory.naoPodeSerFutura", "Não pode ser futura") : undefined}
            />
          </>
        ) : (
          <>
            <CampoTexto label={t("inventory.razaoSocial", "Razão social")} span={8} value={form.razao_social} onChange={(v) => set("razao_social", v)} readOnly={readOnly} maxLength={255} />
            <CampoTexto label="CNPJ" span={4} value={form.cnpj} onChange={(v) => set("cnpj", v)} readOnly={readOnly} inputMode="numeric" maxLength={32} />
            <CampoTexto label={t("inventory.inscricaoEstadual2", "Inscrição estadual")} span={4} value={form.inscricao_estadual} onChange={(v) => set("inscricao_estadual", v)} readOnly={readOnly} maxLength={64} />
          </>
        )}
      </div>
    );
  };

  return (
    <CadastroFormShell embedded={variant === "embedded"} title={initialData?.id ? t("inventory.editarParceiro", "Editar parceiro") : t("inventory.novoParceiro", "Novo parceiro")}>
      <div className="mg-b1-record-form">
        <form id={FORMULARIO_PARCEIRO_ID} onSubmit={enviar} className="b1 w-full min-h-0" noValidate data-testid="b1-form" data-densidade={DENSIDADE_BASE1}>
          <Base1PanelTabs
            tabs={abas}
            value={abaAtiva}
            onChange={setAbaAtiva}
            animate={!readOnly}
            animationKey={initialData?.id ?? "novo"}
            renderPanel={renderPainel}
          />
        </form>
      </div>
    </CadastroFormShell>
  );
}
