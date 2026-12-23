import React from "react";
import B1Field, { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import B1Select from "@/components/cadastro/base1/B1Select";
import { useCelular } from "@/components/common/MobileSheet";
import { exemploDoLocale, lerNumeroLocal, paraTextoDeEdicao } from "@/lib/dinheiroDecimal";

const CTL_NUMERO = B1_FIELD_CTL_CLS.replace(" uppercase", " normal-case tabular-nums");

/**
 * Escolha exclusiva em botões (rádio acessível). Quebra linha no celular.
 * `segmentado` (D-PROD-568): mostra no controle segmentado padrão (`ds-segmentado`: trilho cinza, escolhida em branco).
 * `largo`: ocupa duas colunas da grade no computador, para opções de nome comprido.
 * @param {{ rotulo: string, opcoes: Array<{ value: string, label: string }>, value: string, onChange: (v: string) => void,
 *   readOnly?: boolean, testId?: string, span?: 6 | 12, segmentado?: boolean, largo?: boolean }} props
 */
export function EscolhaSegmentada({ rotulo, opcoes, value, onChange, readOnly = false, testId = undefined, span = 12, segmentado = false, largo = false }) {
  // Modelo de linhas (celular, dentro de um cadastro do motor): a escolha vira uma linha com o menu de escolha,
  // igual às outras escolhas do cadastro. Fora do cadastro (diálogos) e no computador, os botões de sempre.
  const celular = useCelular();
  const marca = React.useRef(/** @type {HTMLSpanElement|null} */ (null));
  const [noCadastro, setNoCadastro] = React.useState(false);
  React.useLayoutEffect(() => {
    setNoCadastro(Boolean(celular && marca.current?.closest(".cadastro-b1 .mg-b1-form-grid")));
  }, [celular]);
  if (celular && noCadastro) {
    return (
      <B1Field label={rotulo} span={12} hasValue={Boolean(value)} locked={readOnly} disabled={readOnly}>
        <B1Select
          value={value}
          onChange={(/** @type {React.ChangeEvent<HTMLSelectElement>} */ e) => (readOnly ? undefined : onChange(e.target.value))}
          className={B1_FIELD_CTL_CLS}
          aria-label={rotulo}
          data-testid={testId}
          disabled={readOnly}
        >
          {opcoes.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </B1Select>
      </B1Field>
    );
  }
  return (
    <div className={`col-span-12 min-w-0 ${span === 6 ? "md:col-span-6" : ""} ${largo ? "b1-campo-largo" : ""}`}>
      <span ref={marca} hidden />
      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--ds-texto-2)]">{rotulo}</p>
      <div role="radiogroup" aria-label={rotulo} data-testid={testId} className={segmentado ? "ds-segmentado" : "flex flex-wrap gap-2"}>
        {opcoes.map((o) => {
          const ativo = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={ativo}
              disabled={readOnly && !ativo}
              onClick={() => (readOnly || ativo ? undefined : onChange(o.value))}
              className={
                segmentado
                  ? "min-h-9 min-w-0 flex-auto truncate px-3 text-[13px] font-medium disabled:opacity-50"
                  : `min-h-10 rounded-full border px-4 text-[13px] font-medium transition-colors ${
                      ativo
                        ? "border-[var(--ds-acento-texto)] bg-[color-mix(in_srgb,var(--ds-acento)_12%,transparent)] text-[var(--ds-acento-texto)]"
                        : "border-[var(--ds-borda)] bg-[var(--ds-superficie)] text-[var(--ds-texto)] hover:bg-[var(--ds-superficie-2)] disabled:opacity-50"
                    }`
              }
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Campo numérico localizado (dinheiro, quantidade, preço, percentual): guarda o
 * TEXTO digitado; ao sair do campo, reescreve no formato do locale quando o
 * texto é válido. A conta é feita por quem usa (sem float).
 * @param {{ label: string, value: string, onChange: (v: string) => void, locale: string,
 *   limites: { casas: number, inteiros: number }, casasMin?: number, readOnly?: boolean, required?: boolean,
 *   error?: string|null, span?: number, ajuda?: string|null, testId?: string, sufixo?: string|null, onSair?: (() => void)|null, dica?: string, teclado?: 'decimal'|'text' }} props `teclado`: o de números do iPhone não tem o sinal de menos
 *   `dica` (D-PROD-760): a linha de ajuda embaixo do campo (sem erro).
 *   `onSair` (D-PROD-567): chamado ao sair do campo, depois da reescrita no formato do locale.
 */
export function CampoNumero({
  label,
  value,
  onChange,
  locale,
  limites,
  casasMin = 0,
  readOnly = false,
  required = false,
  error = null,
  span = 4,
  ajuda = null,
  testId = undefined,
  sufixo = null,
  onSair = null,
  dica = undefined,
  teclado = "decimal",
}) {
  const aoSair = () => {
    const r = lerNumeroLocal(value, locale, limites);
    if (r.ok) {
      const formatado = paraTextoDeEdicao(r.valor, locale, { casasMin, casasMax: limites.casas });
      if (formatado !== value) onChange(formatado);
    }
    if (onSair) onSair();
  };
  return (
    <B1Field label={label} required={required} span={span} hasValue={Boolean(String(value ?? "").trim())} locked={readOnly} disabled={readOnly} error={error || undefined} dica={dica}>
      <input
        type="text"
        inputMode={teclado}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        onBlur={readOnly ? undefined : aoSair}
        placeholder={readOnly ? undefined : ajuda ?? exemploDoLocale(locale, Math.min(limites.casas, 2))}
        className={CTL_NUMERO}
        autoComplete="off"
        readOnly={readOnly}
        maxLength={32}
        data-testid={testId}
        aria-label={sufixo ? `${label} (${sufixo})` : undefined}
      />
    </B1Field>
  );
}

/**
 * Campo de dia (AAAA-MM-DD, `<input type="date">`): o valor é o TEXTO do dia,
 * sem `Date` local.
 * @param {{ label: string, value: string, onChange: (v: string) => void, readOnly?: boolean, required?: boolean,
 *   error?: string|null, span?: number, min?: string, max?: string, testId?: string }} props
 */
export function CampoDia({ label, value, onChange, readOnly = false, required = false, error = null, span = 4, min = undefined, max = undefined, testId = undefined }) {
  return (
    <B1Field label={label} required={required} span={span} hasValue locked={readOnly} disabled={readOnly} error={error || undefined}>
      <B1DatePicker
        value={value ?? ""}
        onChange={onChange}
        disabled={readOnly}
        min={min || undefined}
        max={max || undefined}
        className={CTL_NUMERO}
        data-testid={testId}
      />
    </B1Field>
  );
}

/**
 * Valor calculado (somente leitura) dentro da grade do formulário.
 * @param {{ label: string, valor: string, span?: number, testId?: string, destaque?: boolean, dica?: React.ReactNode }} props
 *   `dica` (D-PROD-274): a linha de ajuda embaixo do campo.
 */
export function ValorCalculado({ label, valor, span = 4, testId = undefined, destaque = false, dica = undefined }) {
  return (
    <B1Field label={label} span={span} hasValue locked dica={dica}>
      <output data-testid={testId} className={`${CTL_NUMERO} mg-input min-w-0 ${destaque ? "font-semibold" : ""}`} aria-label={label}>
        <span className="block min-w-0 truncate">{valor}</span>
      </output>
    </B1Field>
  );
}

/**
 * Indicador de diferença ao centavo (falta/sobra/fechado), lido por leitor de tela.
 * @param {{ testId: string, estado: 'fechado'|'falta'|'sobra'|'pendente', texto: string }} props
 */
export function IndicadorDiferenca({ testId, estado, texto }) {
  const celular = useCelular();
  // Celular (modelo de linhas): a nota do modelo, vermelha quando falta ou sobra.
  if (celular) {
    return (
      <p role="status" aria-live="polite" data-testid={testId} data-estado={estado} className={`col-span-12 b1l-apoio${estado === "falta" || estado === "sobra" ? " is-alerta" : ""}`}>
        {texto}
      </p>
    );
  }
  const cor =
    estado === "fechado"
      ? "border-[color-mix(in_srgb,var(--ds-acento)_35%,transparent)] bg-[color-mix(in_srgb,var(--ds-acento)_12%,transparent)] text-[var(--ds-acento-texto)]"
      : estado === "pendente"
        ? "border-[var(--ds-borda)] bg-[var(--ds-superficie-2)] text-[var(--ds-texto-2)]"
        : "border-[var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] text-[var(--ds-aviso-texto)]";
  return (
    <div className="col-span-12 min-w-0">
      <p role="status" aria-live="polite" data-testid={testId} data-estado={estado} className={`rounded-[var(--ds-r-card)] border px-3 py-2 text-[13px] font-medium ${cor}`}>
        {texto}
      </p>
    </div>
  );
}
