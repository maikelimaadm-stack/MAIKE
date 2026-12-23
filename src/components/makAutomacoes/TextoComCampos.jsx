import React, { useLayoutEffect, useRef } from "react";
import B1Field, { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { useCelular } from "@/components/common/MobileSheet";
import { nomesNoTexto, textoParaGuardar, textoParaLer } from "@/domain/makAutomacoes/editor";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

const Mais = ICONE_DA_ACAO.novo.web;
const CTL = B1_FIELD_CTL_CLS.replace(" uppercase", " normal-case");

/**
 * A caixa de digitar. No computador, atrás dela vai o mesmo texto com os campos realçados; no celular, só a caixa.
 * @param {{ nomes: ReadonlyArray<{ nome: string }>, comprido: boolean, realcar: boolean, value: string } & Record<string, any>} props
 */
const Caixa = React.forwardRef(function Caixa(/** @type {any} */ { nomes, comprido, realcar, ...resto }, ref) {
  const controle = comprido ? <textarea ref={ref} rows={2} className={`${CTL} min-h-[4rem] resize-none`} autoComplete="off" {...resto} /> : <input ref={ref} type="text" className={CTL} autoComplete="off" {...resto} />;
  // A letra e o recuo de quem desenha a caixa são do sistema: o realce lê os dela para cair no mesmo lugar.
  const fundo = useRef(/** @type {HTMLSpanElement|null} */ (null));
  useLayoutEffect(() => {
    const [atras, caixa] = [fundo.current, fundo.current?.nextElementSibling];
    if (!atras || !caixa) return;
    const e = getComputedStyle(caixa);
    const altura = caixa.clientHeight - parseFloat(e.paddingTop) - parseFloat(e.paddingBottom);
    Object.assign(atras.style, { padding: e.padding, font: e.font, letterSpacing: e.letterSpacing, lineHeight: comprido || !(altura > 0) ? e.lineHeight : `${altura}px` });
  });
  if (!realcar) return controle;
  return (
    <span className="mk-aut__caixa">
      <span ref={fundo} className="mk-aut__realce" aria-hidden>
        {String(resto.value).split(/(\{[^{}]+\})/).map((p, i) => (nomes.some((/** @type {{ nome: string }} */ n) => `{${n.nome}}`.toLowerCase() === p.toLowerCase()) ? <mark key={i}>{p}</mark> : <React.Fragment key={i}>{p}</React.Fragment>))}
      </span>
      {controle}
    </span>
  );
});

/**
 * Um texto que cita os dados: a pessoa lê {Parceiro}, guarda-se {parceiro}. "+ Campo" escreve o nome onde está o cursor.
 * @param {{ label: string, value: string, campos: readonly any[], onChange: (v: string) => void, required?: boolean, comprido?: boolean, maxLength: number, testId: string }} props
 */
export default function TextoComCampos({ label, value, campos, onChange, required = false, comprido = false, maxLength, testId }) {
  const celular = useCelular();
  const caixa = useRef(/** @type {any} */ (null));
  const nomes = nomesNoTexto(campos);
  const texto = textoParaLer(value, nomes);
  const guardar = (/** @type {string} */ v) => onChange(textoParaGuardar(v, nomes).slice(0, maxLength));
  const incluir = (/** @type {string} */ id) => {
    const marca = `{${nomes.find((n) => n.id === id)?.nome}}`;
    const [de, ate] = [caixa.current?.selectionStart ?? texto.length, caixa.current?.selectionEnd ?? texto.length];
    guardar(`${texto.slice(0, de)}${marca}${texto.slice(ate)}`);
  };
  return (
    <>
      <B1Field label={label} required={required} span={12} multiline={comprido} hasValue={Boolean(texto.trim())}>
        <Caixa ref={caixa} nomes={nomes} comprido={comprido} realcar={!celular} value={texto} onChange={(/** @type {any} */ e) => guardar(e.target.value)} data-testid={testId} />
      </B1Field>
      {nomes.length ? (
        <div className="mk-aut__campo-no-texto col-span-12">
          <MenuSuspenso
            className="mk-aut__mais" rotulo={t("automation.campoEm", "Incluir um campo em {{rotulo}}", { rotulo: label })} testId={`${testId}-campo`} alinhar="start"
            icone={<><Mais className="h-4 w-4" aria-hidden /> {t("automation.campoNoTexto", "Campo no texto")}</>}
            menu={{ itens: nomes.map((n) => ({ id: n.id, titulo: n.nome })), aoEscolher: incluir }}
          />
        </div>
      ) : null}
    </>
  );
}
