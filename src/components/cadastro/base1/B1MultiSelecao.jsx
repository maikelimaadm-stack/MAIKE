import React from "react";
import * as Popover from "@radix-ui/react-popover";
import { ChevronDown } from "lucide-react";
import { focoFicaOndeEsta } from "./janelaUnica";
import { useCelular } from "@/components/common/MobileSheet";
import { useListaDoSistema } from "@/lib/nativo/listaDoSistema";

/**
 * Campo de marcar vários do motor Base1 (D-PROD-164): no lugar das pílulas, o
 * campo mostra o que está marcado e abre a mesma janela de marcar dos filtros
 * do mapa (`mk-map-multi-popup`), ancorada ao campo inteiro e alinhada à
 * direita, em todos os tamanhos de tela. Cada opção tem a caixa de marcar à
 * direita (D-PROD-168). Opção: texto (valor = rótulo) ou `{ value, label }`.
 *
 * @param {{
 *   rotulo: string,
 *   opcoes: Array<string | { value: string, label: string }>,
 *   valor: string[],
 *   onChange: (proximos: string[]) => void,
 *   disabled?: boolean,
 *   placeholder?: string,
 *   id?: string,
 *   'aria-invalid'?: boolean,
 *   'aria-describedby'?: string,
 * }} props
 */
export default function B1MultiSelecao({
  rotulo,
  opcoes,
  valor,
  onChange,
  disabled = false,
  placeholder = "",
  id = undefined,
  "aria-invalid": ariaInvalid = undefined,
  "aria-describedby": ariaDescribedBy = undefined,
}) {
  const [open, setOpen] = React.useState(false);
  const wrapperRef = React.useRef(/** @type {HTMLDivElement | null} */ (null));
  // Fechou porque o usuário foi para outro lugar (clique ou foco fora): o foco fica onde ele foi.
  const saiuParaFora = React.useRef(false);
  const campo = React.useCallback(() => wrapperRef.current?.closest(".mg-field") ?? wrapperRef.current, []);
  const ancoraRef = React.useMemo(
    () => ({ current: { getBoundingClientRect: () => (campo() ?? document.body).getBoundingClientRect() } }),
    [campo],
  );
  const itens = opcoes.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  const marcados = itens.filter((o) => valor.includes(o.value));
  // iPhone (app), no celular: a janela de marcar abre na lista do sistema, com a mesma marca a cada toque
  // (D-PROD-485). Em qualquer outro lugar vale a janela da página.
  const celular = useCelular();
  const noSistema = useListaDoSistema({
    aberta: celular && open && !disabled,
    titulo: rotulo,
    opcoes: itens.map((o) => ({ id: o.value, rotulo: o.label })),
    marcados: marcados.map((o) => o.value),
    multipla: true,
    aoMarcar: (ids) => onChange(itens.filter((o) => ids.includes(o.value)).map((o) => o.value)),
    aoFechar: () => setOpen(false),
  });

  // Campo aberto (como no design): `is-open` no .mg-field enquanto a janela está aberta.
  React.useEffect(() => {
    const el = wrapperRef.current?.closest(".mg-field");
    if (!el) return undefined;
    el.classList.toggle("is-open", open);
    if (open) saiuParaFora.current = false;
    return () => el.classList.remove("is-open");
  }, [open]);

  /** @param {string} opcao valor da opção */
  const alternar = (opcao) => {
    // Mantém a ordem da lista de opções, não a ordem dos cliques.
    const proximos = valor.includes(opcao) ? valor.filter((v) => v !== opcao) : [...valor, opcao];
    onChange(itens.filter((o) => proximos.includes(o.value)).map((o) => o.value));
  };

  return (
    <Popover.Root open={open && !noSistema} onOpenChange={(o) => setOpen(disabled ? false : o)}>
      <Popover.Anchor virtualRef={/** @type {any} */ (ancoraRef)} />
      <div
        ref={wrapperRef}
        className="relative mk-sel-campo w-full"
        onClick={() => {
          if (!disabled) setOpen((o) => !o);
        }}
      >
        <input
          id={id}
          readOnly
          value={marcados.map((o) => o.label).join(", ")}
          placeholder={placeholder}
          disabled={disabled}
          role="combobox"
          aria-label={id ? undefined : rotulo}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-invalid={ariaInvalid}
          aria-describedby={ariaDescribedBy}
          onKeyDown={(e) => {
            if (disabled) return;
            if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
            }
          }}
          className="flex w-full bg-transparent pr-8 h-8 text-xs rounded-none cursor-pointer outline-none uppercase"
          style={{ textTransform: "uppercase" }}
        />
        <ChevronDown className="mk-ac-chev" aria-hidden />
      </div>
      <Popover.Portal>
        <Popover.Content
          align="end"
          side="bottom"
          sideOffset={5}
          collisionPadding={8}
          aria-label={rotulo}
          className="mk-map-multi-popup"
          onInteractOutside={(e) => {
            // Clique no próprio campo: quem abre e fecha é o campo.
            const el = campo();
            if (el && e.target instanceof Node && el.contains(e.target)) e.preventDefault();
            else saiuParaFora.current = true;
          }}
          onCloseAutoFocus={(e) => {
            // Fechou por clique/foco em outro lugar (ex.: outra lista): o foco fica lá, senão a outra lista fechava.
            if (saiuParaFora.current || focoFicaOndeEsta(e)) {
              saiuParaFora.current = false;
              e.preventDefault();
              return;
            }
            const alvo = wrapperRef.current?.querySelector("input");
            if (alvo) {
              e.preventDefault();
              alvo.focus();
            }
          }}
        >
          <div className="mk-map-multi-title">{rotulo}</div>
          <div className="mk-map-multi-options">
            {itens.map((o) => (
              <label key={o.value}>
                <span>{o.label}</span>
                <input type="checkbox" checked={valor.includes(o.value)} onChange={() => alternar(o.value)} disabled={disabled} />
              </label>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
