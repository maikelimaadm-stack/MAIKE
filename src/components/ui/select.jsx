"use client"

import * as React from "react"
import * as SelectPrimitive from "@radix-ui/react-select"
import { Check, ChevronDown, ChevronUp, X } from "lucide-react"

import { cn } from "@/lib/utils"
import { useCelular } from "@/components/common/MobileSheet"
import { textoDoNo, useListaDoSistema } from "@/lib/nativo/listaDoSistema"
import { t } from "@/lib/i18n"

/**
 * O que a raiz conta ao gatilho e à lista no celular (D-PROD-494).
 * @type {React.Context<null | { celular: boolean, titulo: string, gatilho: React.MutableRefObject<HTMLElement | null>, fechar: () => void }>}
 */
const SelectNoCelularCtx = React.createContext(/** @type {any} */ (null))

/**
 * Lê os `SelectItem` de dentro do `SelectContent`, na ordem da tela: listas vindas de `.map`, grupos e fragmentos.
 * @param {React.ReactNode} filhos
 * @param {boolean} [dentro] já está dentro do `SelectContent`
 * @param {Array<{ value: string, label: string, disabled: boolean }>} [lista]
 */
function itensDoSelect(filhos, dentro = false, lista = []) {
  React.Children.forEach(filhos, (no) => {
    if (!React.isValidElement(no)) return
    const p = /** @type {any} */ (no.props)
    if (no.type === SelectItem) {
      if (dentro) lista.push({ value: String(p.value), label: textoDoNo(p.children).trim(), disabled: Boolean(p.disabled) })
    } else if (no.type === SelectContent) itensDoSelect(p.children, true, lista)
    else if (no.type === React.Fragment || no.type === SelectGroup) itensDoSelect(p.children, dentro, lista)
  })
  return lista
}

/**
 * O nome do campo, para o título da lista no celular: o rótulo do próprio gatilho, o `<label>` ligado a ele ou o
 * do bloco em que ele está.
 * @param {HTMLElement | null} el
 */
function tituloDoCampo(el) {
  const limpo = (/** @type {string | null | undefined} */ t) => String(t || "").replace(/\s*\*\s*$/, "").trim()
  if (!el) return t("common.selecione", "Selecione")
  const ligado = el.id ? Array.from(el.ownerDocument.querySelectorAll("label")).find((l) => l.htmlFor === el.id) : null
  return (
    limpo(el.getAttribute("aria-label")) ||
    limpo(ligado?.textContent) ||
    limpo(el.closest(".mg-field, [data-b1-linha]")?.querySelector("label")?.textContent) ||
    limpo(el.parentElement?.querySelector("label")?.textContent) ||
    t("common.selecione", "Selecione")
  )
}

/**
 * Raiz do seletor. No computador e no tablet é o Select do Radix, do mesmo jeito de sempre.
 *
 * No celular a lista abre INTEIRA, como toda lista de opções (D-PROD-494): no app do iPhone quem desenha é a lista
 * do sistema, a mesma do `B1Select`; no resto, a folha do próprio Select sobe até o topo, com o nome do campo e o ✕
 * (desenho em `maike-mobile-shell.css`). Para isso a raiz guarda o "aberto" e, quando ninguém passa `value`, o valor.
 *
 * @param {React.ComponentPropsWithoutRef<typeof SelectPrimitive.Root>} propriedades
 */
function Select({ children, open, defaultOpen, onOpenChange, value, defaultValue, onValueChange, disabled, ...props }) {
  const celular = useCelular()
  const gatilho = React.useRef(/** @type {HTMLElement | null} */ (null))
  const [abertoProprio, setAbertoProprio] = React.useState(Boolean(defaultOpen))
  const [valorProprio, setValorProprio] = React.useState(defaultValue)
  const [titulo, setTitulo] = React.useState("")
  const aberto = open !== undefined ? Boolean(open) : abertoProprio
  const valor = value !== undefined ? value : valorProprio ?? ""

  /** @param {boolean} proximo */
  const mudarAberto = (proximo) => {
    if (proximo) setTitulo(tituloDoCampo(gatilho.current))
    if (open === undefined) setAbertoProprio(proximo)
    onOpenChange?.(proximo)
  }
  /** @param {string} proximo */
  const mudarValor = (proximo) => {
    if (value === undefined) setValorProprio(proximo)
    onValueChange?.(proximo)
  }

  const itens = celular && aberto ? itensDoSelect(children) : []
  const noSistema = useListaDoSistema({
    aberta: celular && aberto && !disabled && itens.length > 0,
    // Aberto de fora (`open` já vem ligado): o título é lido na hora, do gatilho que já está na tela.
    titulo: titulo || tituloDoCampo(gatilho.current),
    opcoes: itens.map((o) => ({ id: o.value, rotulo: o.label, desativada: o.disabled })),
    marcados: itens.some((o) => o.value === valor) ? [String(valor)] : [],
    aoEscolher: mudarValor,
    aoFechar: () => mudarAberto(false),
  })

  const contexto = React.useMemo(
    () => ({ celular, titulo, gatilho, fechar: () => mudarAberto(false) }),
    // `fechar` só depende do que `mudarAberto(false)` usa: `open` e `onOpenChange`.
    [celular, titulo, open, onOpenChange],
  )

  return (
    <SelectNoCelularCtx.Provider value={contexto}>
      <SelectPrimitive.Root
        {...props}
        disabled={disabled}
        value={valor}
        onValueChange={mudarValor}
        open={aberto && !noSistema}
        onOpenChange={mudarAberto}>
        {children}
      </SelectPrimitive.Root>
    </SelectNoCelularCtx.Provider>
  )
}

const SelectGroup = SelectPrimitive.Group

const SelectValue = SelectPrimitive.Value

const SelectTrigger = React.forwardRef(({ className, children, ...props }, ref) => {
  const gatilho = React.useContext(SelectNoCelularCtx)?.gatilho
  // A raiz precisa do gatilho para achar o nome do campo (título da lista no celular).
  const juntar = React.useCallback(
    (/** @type {HTMLButtonElement | null} */ el) => {
      if (gatilho) gatilho.current = el
      if (typeof ref === "function") ref(el)
      else if (ref) ref.current = el
    },
    [gatilho, ref],
  )
  return (
    <SelectPrimitive.Trigger
      ref={juntar}
      className={cn(
        // Design System G3 (D-PROD-462): a caixa vem de .ds-campo (ds-campos.css).
        "ds-campo flex h-9 w-full items-center justify-between whitespace-nowrap px-3 py-2 text-sm focus:outline-none disabled:cursor-not-allowed [&>span]:line-clamp-1",
        className
      )}
      {...props}>
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDown className="h-4 w-4" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
})
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName

const SelectScrollUpButton = React.forwardRef(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollUpButton
    ref={ref}
    className={cn("flex cursor-default items-center justify-center py-1", className)}
    {...props}>
    <ChevronUp className="h-4 w-4" />
  </SelectPrimitive.ScrollUpButton>
))
SelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName

const SelectScrollDownButton = React.forwardRef(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollDownButton
    ref={ref}
    className={cn("flex cursor-default items-center justify-center py-1", className)}
    {...props}>
    <ChevronDown className="h-4 w-4" />
  </SelectPrimitive.ScrollDownButton>
))
SelectScrollDownButton.displayName =
  SelectPrimitive.ScrollDownButton.displayName

const SelectContent = React.forwardRef(
  /**
   * Contrato declarado (D-PROD-115), como no `button.jsx`: as props do
   * `SelectPrimitive.Content` do Radix, com `children`. Zero mudança de runtime.
   *
   * @param {React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>} propriedades
   * @param {React.Ref<HTMLDivElement>} ref
   */
  ({ className, children, position = "popper", ...props }, ref) => {
  const noCelular = React.useContext(SelectNoCelularCtx)
  return (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      data-ds-surface="overlay"
      ref={ref}
      className={cn(
        "mk-select relative z-50 max-h-96 min-w-[8rem] overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
        position === "popper" &&
          "data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
        className
      )}
      position={position}
      {...props}>
      {/* Celular (D-PROD-494): a folha sobe inteira, então leva o cabeçalho das outras folhas — ✕ e o nome do campo. */}
      {noCelular?.celular ? (
        <div className="mk-select__cab mk-sheet__head">
          <button type="button" className="mk-sheet__close" aria-label={t("common.fechar", "Fechar")} title={t("common.fechar", "Fechar")} onClick={noCelular.fechar}>
            <X size={20} aria-hidden />
          </button>
          <span className="mk-sheet__title">{noCelular.titulo}</span>
          <span className="mk-sheet__close-gap" aria-hidden />
        </div>
      ) : null}
      <SelectScrollUpButton />
      <SelectPrimitive.Viewport
        className={cn("p-1", position === "popper" &&
          "h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]")}>
        {children}
      </SelectPrimitive.Viewport>
      <SelectScrollDownButton />
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
  )
  })
SelectContent.displayName = SelectPrimitive.Content.displayName

const SelectLabel = React.forwardRef(({ className, ...props }, ref) => (
  <SelectPrimitive.Label
    ref={ref}
    className={cn("px-2 py-1.5 text-sm font-semibold", className)}
    {...props} />
))
SelectLabel.displayName = SelectPrimitive.Label.displayName

const SelectItem = React.forwardRef(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Item
    ref={ref}
    className={cn(
      "mk-select-item relative flex w-full cursor-default select-none items-center rounded-sm py-1.5 pl-2 pr-8 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
      className
    )}
    {...props}>
    <span className="absolute right-2 flex h-3.5 w-3.5 items-center justify-center">
      <SelectPrimitive.ItemIndicator>
        <Check className="h-4 w-4" />
      </SelectPrimitive.ItemIndicator>
    </span>
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
))
SelectItem.displayName = SelectPrimitive.Item.displayName

const SelectSeparator = React.forwardRef(({ className, ...props }, ref) => (
  <SelectPrimitive.Separator
    ref={ref}
    className={cn("-mx-1 my-1 h-px bg-muted", className)}
    {...props} />
))
SelectSeparator.displayName = SelectPrimitive.Separator.displayName

export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
  SelectScrollUpButton,
  SelectScrollDownButton,
}
