import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

// Design System G3 (D-PROD-458): cada variante leva um marcador `ds-btn--*` (primario | secundario |
// destrutivo | fantasma) que src/styles/ds-botoes.css pinta com os tokens --ds-*. O `default` continua
// secundário (branco), como já era na tela desde D-PROD-147 — o `ghost` também; o verde fica para quem pede `bg-emerald`/`bg-green`.
const buttonVariants = cva(
  "mk-ui-button inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "ds-btn--secundario bg-primary text-primary-foreground hover:bg-primary/90",
        destructive:
          "ds-btn--destrutivo bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline:
          "ds-btn--secundario mk-btn-cinza border border-transparent bg-white hover:bg-[#FAFCFE] hover:text-accent-foreground",
        secondary:
          "ds-btn--secundario mk-btn-cinza bg-white text-secondary-foreground hover:bg-[#FAFCFE]",
        ghost: "ds-btn--fantasma hover:bg-accent hover:text-accent-foreground",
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
   * Zero mudança de runtime: HTML, classes, variantes, tamanhos e `Slot` são os
   * mesmos.
   *
   * @param {ButtonProps} propriedades
   * @param {React.Ref<HTMLButtonElement>} ref
   */
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      (<Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props} />)
    );
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
