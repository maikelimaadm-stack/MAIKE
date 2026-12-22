import React from "react";
import { ChevronsUpDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useMenuDoBotao } from "@/components/navigation/useMenuDoBotao";
import { t } from "@/lib/i18n";

/** O menu suspenso do ui não declara as props (como no `Layout`, D-PROD-294). */
/** @type {React.ComponentType<any>} */ const Conteudo = DropdownMenuContent;
/** @type {React.ComponentType<any>} */ const ItemMarcado = DropdownMenuCheckboxItem;
/** @type {React.ComponentType<any>} */ const Rotulo = DropdownMenuLabel;

/**
 * A empresa aberta, no topo do computador e do tablet: o nome abre um menu suspenso com o ✓ na atual. Sem lista de
 * empresas para escolher (ainda carregando ou sem acesso), é só o nome. No iPad o menu é o do sistema (D-PROD-722).
 *
 * @param {{
 *   empresas: Array<{ id: string, apelido?: string, nome?: string }>,
 *   empresaSelecionada: string | null,
 *   empresaNome: string,
 *   aoTrocarEmpresa: (id: string) => void,
 * }} props
 */
export default function SeletorDeEmpresa({ empresas, empresaSelecionada, empresaNome, aoTrocarEmpresa }) {
  const menu = useMenuDoBotao({
    titulo: t("common.trocarEmpresa", "Trocar empresa"),
    itens: [{ id: "empresas", titulo: "", filhos: empresas.map((e) => ({ id: String(e.id), titulo: e.apelido || e.nome || "", marcado: e.id === empresaSelecionada })) }],
    aoEscolher: (id) => {
      const escolhida = empresas.find((e) => String(e.id) === id);
      if (escolhida) aoTrocarEmpresa(escolhida.id);
    },
  });
  if (!empresas.length) return <span className="mk-topo__empresa mk-topo__empresa--fixa">{empresaNome}</span>;
  return (
    <DropdownMenu open={menu.aberto} onOpenChange={menu.aoMudar}>
      <DropdownMenuTrigger asChild>
        <button ref={menu.ref} type="button" className="mk-topo__empresa" title={t("common.trocarEmpresa", "Trocar empresa")} aria-label={t("settings.trocarEmpresa2", "Trocar empresa: {{empresaNome}}", { empresaNome })} data-testid="topo-empresa">
          <span>{empresaNome}</span>
          <ChevronsUpDown aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <Conteudo side="bottom" align="start" className="w-64" data-testid="topo-empresas">
        <Rotulo className="text-xs text-slate-500 font-normal">{t("common.trocarEmpresa", "Trocar empresa")}</Rotulo>
        {empresas.map((empresa) => (
          <ItemMarcado
            key={empresa.id}
            checked={empresa.id === empresaSelecionada}
            onSelect={() => aoTrocarEmpresa(empresa.id)}
            className="text-xs"
            data-empresa={empresa.id}
          >
            {empresa.apelido || empresa.nome || ""}
          </ItemMarcado>
        ))}
      </Conteudo>
    </DropdownMenu>
  );
}
