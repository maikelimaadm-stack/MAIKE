import * as React from "react"
import { cva } from "class-variance-authority";

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-primary text-primary-foreground shadow hover:bg-primary/80",
        secondary:
          "border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground shadow hover:bg-destructive/80",
        outline: "text-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

/**
 * D-PROD-458 (Design System G3): o selo é ponto + texto, sem fundo colorido (.ds-selo em ds-selecao.css).
 * A cor do ponto vem de `tom`; sem `tom`, sai da cor que a tela já pedia nas classes
 * (verde → ok, âmbar/laranja → aviso, vermelho → erro, azul/roxo → info, o resto → neutro).
 * @param {string} [variant]
 * @param {string} [className]
 * @returns {"ok" | "aviso" | "erro" | "info" | "neutro"}
 */
export function tomDoSelo(variant, className) {
  const c = String(className || "");
  if (/\b(?:bg|text|border)-(?:emerald|green)-/.test(c)) return "ok";
  if (/\b(?:bg|text|border)-(?:amber|orange|yellow)-/.test(c)) return "aviso";
  if (/\b(?:bg|text|border)-(?:red|rose)-/.test(c) || variant === "destructive") return "erro";
  if (/\b(?:bg|text|border)-(?:blue|sky|indigo|violet|purple)-/.test(c)) return "info";
  return "neutro";
}

/**
 * @param {React.HTMLAttributes<HTMLDivElement> & {
 *   variant?: "default" | "secondary" | "destructive" | "outline",
 *   tom?: "ok" | "aviso" | "erro" | "info" | "neutro",
 * }} props
 */
function Badge({
  className,
  variant,
  tom,
  ...props
}) {
  const t = tom || tomDoSelo(variant, className);
  return (<div className={cn(badgeVariants({ variant }), className, "ds-selo", `ds-selo--${t}`)} {...props} />);
}

export { Badge, badgeVariants }
