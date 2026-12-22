import React from "react";
import { Droplets, AlertTriangle, Wrench, DollarSign } from "lucide-react";
import { casasDaEmpresa, comSimbolo, numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

function CardMini({ label, value, IconComponent, color = "text-[color:var(--ds-texto)]" }) {
  return (
    <div className="rounded-[var(--ds-r-card)] border border-[color:var(--ds-linha)] bg-[var(--ds-superficie)] p-2 shadow-[var(--ds-s1)]">
      <div className="flex items-center gap-2">
        <IconComponent className={`h-4 w-4 ${color}`} />
        <div>
          <div className="text-[10px] text-[color:var(--ds-texto-2)]">{label}</div>
          <div className="text-sm font-bold text-[color:var(--ds-texto)]">{value}</div>
        </div>
      </div>
    </div>
  );
}

export default function BebedouroResumoCards({ bebedouros = [], historico = [], alertas = [] }) {
  const ativos = bebedouros.filter((item) => item.status === "Ativo").length;
  const manutencao = bebedouros.filter((item) => item.status === "Em manutenção").length;
  const custo = historico.reduce((sum, item) => sum + Number(item.custo || 0), 0);

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
      <CardMini label={t("livestock.total", "Total")} value={bebedouros.length} IconComponent={Droplets} color="text-[color:var(--ds-info)]" />
      <CardMini label={t("livestock.ativos", "Ativos")} value={ativos} IconComponent={Droplets} color="text-[color:var(--ds-acento-texto)]" />
      <CardMini label={t("common.manutencao", "Manutenção")} value={manutencao} IconComponent={Wrench} color="text-[color:var(--ds-aviso-texto)]" />
      <CardMini label={t("livestock.alertas", "Alertas")} value={alertas.length} IconComponent={AlertTriangle} color="text-[color:var(--ds-erro)]" />
      <CardMini label={t("livestock.custosAcumulados", "Custos acumulados")} value={comSimbolo(numeroNaTela(custo, { minimumFractionDigits: casasDaEmpresa() }))} IconComponent={DollarSign} color="text-[color:var(--ds-texto)]" />
    </div>
  );
}