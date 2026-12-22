import React from "react";
import { Badge } from "@/components/ui/badge";
import { t } from "@/lib/i18n";

export default function BebedouroStatusBadge({ visual }) {
  const classes = {
    baixo: "bg-[var(--ds-acento-anel)] text-[color:var(--ds-acento-texto)] border-[color:var(--ds-acento-anel)]",
    medio: "bg-[var(--ds-aviso-fundo)] text-[color:var(--ds-aviso-texto)] border-[color:var(--ds-aviso-borda)]",
    alto: "bg-[var(--ds-erro-fundo)] text-[color:var(--ds-erro)] border-[color:var(--ds-erro-borda)]"
  };

  return <Badge variant="outline" className={`text-xs ${classes[visual?.nivel] || classes.baixo}`}>{visual?.label || t("common.ok", "OK")}</Badge>;
}