import React from "react";
import B1Field, { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import B1Select from "@/components/cadastro/base1/B1Select";

/**
 * Escolha de lista curta do Estoque (Unidade, Motivo): o mesmo campo do `CampoSelect` da gestão (B1Field + B1Select,
 * MAIÚSCULAS, sem a opção vazia), mas sem forçar "Pesquisar…" — o B1Select só mostra a pesquisa acima de 8 opções,
 * como pede o padrão visual (D-PROD-544). Quando o pop-up pequeno preso ao campo entrar na peça base, esta tela
 * passa a usá-lo sem mudar aqui.
 * @param {{ label: string, value: string, onChange: (v: string) => void, options: Array<{ value: string, label: string }>,
 *   readOnly?: boolean, required?: boolean, error?: string, span?: number, placeholder?: string, dica?: React.ReactNode }} props
 */
export default function CampoEscolhaCurta({ label, value, onChange, options, readOnly = false, required = false, error = undefined, span = 6, placeholder = undefined, dica = undefined }) {
  return (
    <B1Field label={label} required={required} span={span} hasValue={Boolean(value)} locked={readOnly} disabled={readOnly} error={error} dica={dica}>
      <B1Select
        aria-label={label}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        disabled={readOnly}
        className={B1_FIELD_CTL_CLS}
        semOpcaoVazia
        maiusculas
      >
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </B1Select>
    </B1Field>
  );
}
