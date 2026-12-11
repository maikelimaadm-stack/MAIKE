import * as React from "react"

import { cn } from "@/lib/utils"

const Input = React.forwardRef(
  /** @param {React.InputHTMLAttributes<HTMLInputElement>} props
   * @param {React.ForwardedRef<HTMLInputElement>} ref */
  ({ className, type, ...props }, ref) => {
  return (
    (<input
      type={type}
      data-ds-interaction="field"
      className={cn(
        // Design System G3 (D-PROD-462): borda, raio, fundo, sombra e foco vêm de .ds-campo (ds-campos.css).
        "ds-campo flex h-9 w-full px-3 py-1 text-base file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground focus-visible:outline-none disabled:cursor-not-allowed md:text-sm",
        className
      )}
      ref={ref}
      {...props} />)
  );
})
Input.displayName = "Input"

export { Input }
