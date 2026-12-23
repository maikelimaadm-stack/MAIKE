import React, { useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import B1Select from "@/components/cadastro/base1/B1Select";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import B1HoraPicker from "@/components/cadastro/base1/B1HoraPicker";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { B1Switch } from "@/components/cadastro/base1/Base1Ui";
import { exemploDoLocale, formatarMoeda, paraTextoDeEdicao } from "@/lib/dinheiroDecimal";
import { lerNumero, tecladoDoNumero } from "@/domain/makStudio/lerNumero";
import { ehDinheiro, valorNoRegistro } from "@/domain/makStudio/usoNaTela";
import { t } from "@/lib/i18n";

const CTL = B1_FIELD_CTL_CLS.replace(" uppercase", " normal-case");
/** O cadastro de mentira da prévia: ela não consulta os cadastros da fazenda. */
const EXEMPLO = "exemplo";
const doExemplo = (/** @type {string} */ rotulo) => ({ id: EXEMPLO, rotulo: t("studio.exemplo", "{{rotulo}} (exemplo)", { rotulo }) });

/**
 * Número: guarda o texto digitado e entrega o valor como o módulo o grava. O que não é número vai como foi digitado, e a
 * conferência do módulo diz o que está errado.
 * @param {{ campo: any, onChange: (v: any) => void } & Record<string, any>} props
 */
function Numero({ campo, onChange, ...resto }) {
  const deFora = campo.valor === null ? "" : /^-?\d+(\.\d+)?$/.test(String(campo.valor)) ? paraTextoDeEdicao(String(campo.valor), undefined, { casasMin: campo.casas_a_vista ?? campo.casas ?? 0, casasMax: campo.casas }) : String(campo.valor);
  const [digitado, setDigitado] = useState(/** @type {string|null} */ (null));
  // Parado, o dinheiro mostra a moeda; ao tocar, vira o número para corrigir.
  const [dentro, setDentro] = useState(false);
  const parado = !dentro && ehDinheiro(campo) && /^\d+(\.\d+)?$/.test(String(campo.valor ?? "")) ? formatarMoeda(String(campo.valor), { casasMax: campo.casas }) : null;
  return (
    <input
      {...resto}
      type="text"
      inputMode={tecladoDoNumero(campo)}
      autoComplete="off"
      className={`${CTL} tabular-nums`}
      value={digitado ?? parado ?? deFora}
      placeholder={exemploDoLocale(/** @type {any} */ (undefined), Math.min(campo.casas ?? 0, 2))}
      onChange={(e) => {
        setDigitado(e.target.value);
        onChange(lerNumero(e.target.value, campo.casas ?? 0) ?? (e.target.value.trim() || null));
      }}
      onFocus={() => setDentro(true)}
      onBlur={() => { setDigitado(null); setDentro(false); }}
    />
  );
}

/**
 * Um campo de um módulo criado, com as peças de sempre. O que depende de estar em uso (cadastro, foto e posição) vem em
 * `emUso`; na prévia, que não consulta nada, o cadastro é um exemplo e a foto e a posição só mostram o lugar delas.
 * @param {{ campo: any, novo?: boolean, onChange: (valor: any) => void, emUso?: Record<string, (campo: any, onChange: (valor: any) => void) => React.ReactElement> }} props
 *   `campo`: o que `formularioDoRegistro` descreve; `emUso`: por controle
 */
export default function CampoDoModulo({ campo, novo = false, onChange, emUso = undefined }) {
  const { controle, valor, editavel, rotulo } = campo;
  if (emUso?.[controle]) return emUso[controle](campo, onChange);
  const cheio = !(valor === null || valor === undefined || valor === "" || (Array.isArray(valor) && !valor.length));
  const soLer = !editavel || ["numero_automatico", "fotos", "assinatura", "posicao", "ponto"].includes(controle);
  const comum = { "aria-label": rotulo, "data-testid": `previa-${campo.id}` };
  const texto = (/** @type {string} */ v) => <input {...comum} type="text" readOnly value={v} className={CTL} />;
  const opcoes = (campo.opcoes ?? []).map((/** @type {any} */ o) => ({ value: o.id, label: o.rotulo }));
  const daLista = (/** @type {any[]} */ lista, /** @type {string} */ v, /** @type {(v: string) => void} */ ao) => (
    <B1Select {...comum} value={v} onChange={(/** @type {any} */ e) => ao(e.target.value)} className={B1_FIELD_CTL_CLS} semOpcaoVazia maiusculas>
      <option value="" />
      {lista.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </B1Select>
  );
  const exemplo = doExemplo(rotulo);

  /** @returns {React.ReactElement} */
  const controleDoCampo = () => {
    if (controle === "numero_automatico") return texto(valor ? String(valor) : t("studio.automatico", "Automático"));
    if (controle === "fotos") return texto(t("studio.tirarOuEscolherFoto", "Tirar ou escolher foto"));
    if (controle === "assinatura") return texto(t("studio.assinarNaTela", "Assinar na tela"));
    if (controle === "posicao") return texto(t("studio.posicaoDoAparelho", "Posição do aparelho"));
    if (controle === "ponto") return texto(t("studio.posicaoOuCoordenada", "Posição do aparelho ou coordenada"));
    if (soLer) return texto(valorNoRegistro(campo, valor));
    switch (controle) {
      case "texto_longo": return <textarea {...comum} rows={2} className={`${CTL} min-h-[2.5rem] resize-y`} value={valor ?? ""} maxLength={campo.max_caracteres ?? undefined} onChange={(e) => onChange(e.target.value)} />;
      case "numero": return <Numero {...comum} campo={campo} onChange={onChange} />;
      case "data": return <B1DatePicker {...comum} value={valor ?? ""} onChange={onChange} min={campo.minimo ?? undefined} max={campo.maximo ?? undefined} className={CTL} />;
      case "hora": return <B1HoraPicker {...comum} value={valor ?? ""} onChange={onChange} />;
      case "data_hora": return <input {...comum} type="datetime-local" className={CTL} value={paraOCampoDeInstante(valor)} onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)} />;
      case "escolha": return daLista(opcoes, valor ?? "", (v) => onChange(v || null));
      case "varias_escolhas": return <B1MultiSelecao rotulo={rotulo} opcoes={opcoes} valor={valor ?? []} onChange={onChange} />;
      // Obrigatório e sem resposta: um interruptor pareceria já dizer "não".
      case "sim_nao": return campo.obrigatorio
        ? daLista([{ value: "sim", label: t("common.sim", "Sim") }, { value: "nao", label: t("common.nao", "Não") }], typeof valor === "boolean" ? (valor ? "sim" : "nao") : "", (v) => onChange(v ? v === "sim" : null))
        : <B1Switch checked={valor === true} onChange={onChange} ariaLabel={rotulo} />;
      case "cadastro": return campo.multiplo
        ? <B1MultiSelecao rotulo={rotulo} opcoes={[{ value: EXEMPLO, label: exemplo.rotulo }]} valor={(valor ?? []).map((/** @type {any} */ x) => x.id)} onChange={(/** @type {string[]} */ v) => onChange(v.length ? [exemplo] : null)} />
        : daLista([{ value: EXEMPLO, label: exemplo.rotulo }], valor?.id ?? "", (v) => onChange(v ? exemplo : null));
      default: return <input {...comum} type="text" autoComplete="off" className={B1_FIELD_CTL_CLS} value={valor ?? ""} maxLength={campo.max_caracteres ?? undefined} onChange={(e) => onChange(e.target.value)} />;
    }
  };

  if (controle === "periodo" && !soLer) {
    const parte = (/** @type {"de"|"ate"} */ k, /** @type {string} */ nome) => (
      <B1Field label={nome} required={campo.obrigatorio} hasValue error={campo.erro ?? undefined} dica={k === "ate" ? campo.ajuda ?? undefined : undefined} fieldClassName={novo ? "mk-studio__novo" : undefined}>
        <B1DatePicker aria-label={nome} value={valor?.[k] ?? ""} onChange={(/** @type {string} */ v) => { const p = { ...(valor ?? {}), [k]: v }; onChange(p.de || p.ate ? p : null); }} className={CTL} />
      </B1Field>
    );
    return <>{parte("de", t("studio.de", "{{rotulo}}: de", { rotulo }))}{parte("ate", t("studio.ateDoPeriodo", "{{rotulo}}: até", { rotulo }))}</>;
  }
  return (
    <B1Field
      label={novo ? <>{rotulo}<span className="mk-studio__etiqueta">{t("common.novo", "Novo")}</span></> : rotulo}
      required={campo.obrigatorio}
      hasValue={cheio || soLer || controle === "data" || controle === "hora"}
      locked={soLer}
      multiline={controle === "texto_longo"}
      variant={controle === "sim_nao" && !soLer && !campo.obrigatorio ? "switch" : "default"}
      error={campo.erro ?? undefined}
      dica={campo.ajuda ?? undefined}
      fieldClassName={novo ? "mk-studio__novo" : undefined}
    >
      {controleDoCampo()}
    </B1Field>
  );
}

/** O instante gravado, na hora do aparelho, como o campo do navegador espera. @param {any} iso */
const paraOCampoDeInstante = (iso) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "";
};
