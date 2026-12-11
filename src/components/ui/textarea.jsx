import * as React from "react"

import { cn } from "@/lib/utils"

const Textarea = React.forwardRef(({ className, ...props }, ref) => {
  return (
    (<textarea
      data-ds-interaction="field"
      className={cn(
        // Design System G3 (D-PROD-462): a caixa vem de .ds-campo (ds-campos.css).
        "ds-campo flex min-h-[60px] w-full px-3 py-2 text-base focus-visible:outline-none disabled:cursor-not-allowed md:text-sm",
        className
      )}
      ref={ref}
      {...props} />)
  );
})
Textarea.displayName = "Textarea"

export { Textarea }
