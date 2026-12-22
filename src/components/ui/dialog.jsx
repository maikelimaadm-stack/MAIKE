"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef(/** @param {React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>} props @param {React.ForwardedRef<React.ElementRef<typeof DialogPrimitive.Overlay>>} ref */ ({ className, ...props }, ref) =>
<DialogPrimitive.Overlay
  data-ds-surface="backdrop"
  ref={ref}
  className={cn(
    "fixed inset-0 z-50 bg-black/80  data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
    className
  )}
  {...props} />
);
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

const DialogContent = React.forwardRef(/** @param {React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>} props @param {React.ForwardedRef<React.ElementRef<typeof DialogPrimitive.Content>>} ref */ ({ className, children, ...props }, ref) =>
<DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      data-ds-surface="overlay"
    ref={ref}
    className={cn(
      "ds-janela fixed left-[50%] top-[50%] z-50 grid w-[calc(100%-1rem)] max-h-[90vh] max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 overflow-x-hidden overflow-y-auto border bg-background p-3 duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:w-full sm:p-6",
      className
    )}
    {...props}>
      {children}
      <DialogPrimitive.Close
      aria-label={t("common.fechar", "Fechar")}
      className="absolute right-3 top-3 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground sm:right-4 sm:top-4">
        
        <span className="sr-only">{t("common.fechar", "Fechar")}</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPortal>
);
DialogContent.displayName = DialogPrimitive.Content.displayName;

const DialogHeader = ({
  className,
  ...props
}) =>
<div
  className={cn("flex flex-col space-y-1.5 text-center sm:text-left", className)}
  {...props} />;

DialogHeader.displayName = "DialogHeader";

const DialogFooter = ({
  className,
  ...props
}) =>
<div
  className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)}
  {...props} />;

DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef(/** @param {React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>} props @param {React.ForwardedRef<React.ElementRef<typeof DialogPrimitive.Title>>} ref */ ({ className, ...props }, ref) =>
<DialogPrimitive.Title
  ref={ref}
  className={cn("text-lg font-bold leading-none tracking-[-0.02em] text-[color:var(--ds-texto)]", className)}
  {...props} />
);
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef(/** @param {React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>} props @param {React.ForwardedRef<React.ElementRef<typeof DialogPrimitive.Description>>} ref */ ({ className, ...props }, ref) =>
<DialogPrimitive.Description
  ref={ref}
  className={cn("text-sm text-muted-foreground", className)}
  {...props} />
);
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription };