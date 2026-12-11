import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "mk-ui-button inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline:
          "mk-btn-cinza border border-transparent bg-white hover:bg-[#FAFCFE] hover:text-accent-foreground",
        secondary:
          "mk-btn-cinza bg-white text-secondary-foreground hover:bg-[#FAFCFE]",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 rounded-md px-3 text-xs",
        lg: "h-10 rounded-md px-8",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/**
 * Papel do botão na família única do celular (D-PROD-496, `src/styles/ds-botoes-celular.css`).
 *
 * A variante diz o papel: principal (a ação da tela, verde), secundário (branco com borda), perigo (vermelho claro) e
 * texto (só a letra verde). A tela troca o papel passando outra classe `ds-botao--*` no `className` — é assim que um
 * "Excluir" desenhado com a variante `outline` entra como perigo. `size="icon"` marca o botão redondo.
 *
 * Estas classes só têm regra até 767px de largura: no computador o desenho não muda.
 */
const PAPEL_DA_VARIANTE = {
  default: "ds-botao--principal",
  destructive: "ds-botao--perigo",
  outline: "ds-botao--secundario",
  secondary: "ds-botao--secundario",
  ghost: "ds-botao--secundario",
  link: "ds-botao--texto",
}
const TEM_PAPEL = /(?:^|\s)ds-botao--(?:principal|secundario|perigo|texto)(?:\s|$)/

/** @param {unknown} className @param {string | null | undefined} variant */
function papelDoBotao(className, variant) {
  if (typeof className === "string" && TEM_PAPEL.test(className)) return null
  return PAPEL_DA_VARIANTE[variant ?? "default"] ?? null
}

/**
 * Props do botão do design system (P1.4-R1).
 *
 * A P1.4 tinha resolvido o ruído de tipo deste componente anotando o export
 * como `any`. Aquilo apagava o problema e a verificação junto: `variant`,
 * `size`, props HTML, `children` e `ref` deixavam de ser checados em **todas**
 * as chamadas do produto. Supressão global não é tipagem.
 *
 * Aqui o contrato é declarado de verdade — props nativas de `<button>`, as
 * variantes que `buttonVariants` conhece e `asChild` —, e o `forwardRef` infere
 * o tipo do componente a partir dele. Não há cast: `variant` inválido volta a
 * ser erro, e o `ref` é de `HTMLButtonElement`.
 *
 * @typedef {React.ComponentPropsWithoutRef<'button'>
 *   & import('class-variance-authority').VariantProps<typeof buttonVariants>
 *   & { asChild?: boolean }} ButtonProps
 */

const Button = React.forwardRef(
  /**
   * HTML, variantes, tamanhos e `Slot` são os mesmos; o botão só ganha a classe do seu papel na família do celular
   * (`ds-botao--*`), que não tem regra no computador.
   *
   * @param {ButtonProps} propriedades
   * @param {React.Ref<HTMLButtonElement>} ref
   */
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      (<Comp
        data-ds-interaction="button"
        className={cn(
          buttonVariants({ variant, size }),
          papelDoBotao(className, variant),
          size === "icon" && "ds-botao--icone",
          className,
        )}
        ref={ref}
        {...props} />)
    );
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
