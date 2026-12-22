import React from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useMenuDoBotao } from "@/components/navigation/useMenuDoBotao";
import { iconeDaAcao } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

/** @type {React.ComponentType<any>} */ const Item = DropdownMenuItem;
/** @type {React.ComponentType<any>} */ const Rotulo = DropdownMenuLabel;
/** @type {React.ComponentType<any>} */ const Conteudo = DropdownMenuContent;

/** @param {{ acao?: string }} p */
function Icone({ acao }) {
  const Desenho = acao ? iconeDaAcao(/** @type {any} */ (acao)) : null;
  return Desenho ? <Desenho aria-hidden /> : null;
}

/**
 * O menu do nome no computador e no tablet (D-PROD-649/728): quem está na conta, os itens da pessoa e, separado, o Sair,
 * com a versão embaixo. Os itens vêm de `menuDaContaNoComputador`, o mesmo descritor da folha do celular.
 *
 * Abre do pé do menu lateral: a inicial e o nome de quem está na conta (recolhido, só a inicial), com o menu subindo.
 * No iPad o menu é o do sistema (D-PROD-722).
 *
 * @param {{
 *   grupos: import("@/lib/conta/menuDaConta").ItemDaConta[],
 *   aoEscolher: (id: string) => void,
 *   inicial: string,
 *   tituloDoBotao: string,
 *   versao: string|null,
 * }} props
 */
export default function MenuDaContaSuspenso({ grupos, aoEscolher, inicial, tituloDoBotao, versao }) {
  const perfil = grupos.find((g) => g.id === "grupo-perfil")?.filhos?.[0];
  const sair = grupos.find((g) => g.id === "grupo-sair")?.filhos?.[0];
  // Na linha do perfil o texto é a ação: o nome já está no alto do menu.
  const comRotulo = grupos.map((g) => ({
    ...g,
    filhos: g.filhos?.map((f) => (f.id === perfil?.id ? { ...f, titulo: t("settings.minhaConta", "Minha conta") } : f)),
  }));
  const itens = comRotulo.filter((g) => g.id !== "grupo-sair").flatMap((g) => g.filhos ?? []);
  const menu = useMenuDoBotao({ titulo: tituloDoBotao, aoEscolher, itens: comRotulo });

  return (
    <DropdownMenu open={menu.aberto} onOpenChange={menu.aoMudar}>
      <DropdownMenuTrigger asChild>
        <button ref={menu.ref} type="button" className="mk-ml__conta" aria-label={`${t("settings.conta", "Conta")}: ${tituloDoBotao}`} title={tituloDoBotao} data-testid="menu-do-usuario">
          <span className="mk-avatar-conta" aria-hidden="true">{inicial}</span>
          <span className="mk-ml__conta-nome" aria-hidden="true">{tituloDoBotao}</span>
        </button>
      </DropdownMenuTrigger>
      <Conteudo side="top" align="start" className="w-60" data-testid="menu-do-usuario-conteudo">
        {perfil ? (
          <>
            <Rotulo className="text-xs">
              <div className="flex items-center gap-2">
                <span className="mk-avatar-conta mk-avatar-conta--grande" aria-hidden="true"><span>{inicial}</span></span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{perfil.titulo}</span>
                  <span className="block truncate font-normal text-[color:var(--ds-texto-2)]">{perfil.email}</span>
                </span>
              </div>
            </Rotulo>
            <DropdownMenuSeparator />
          </>
        ) : null}
        {itens.map((item) => (
          <Item key={item.id} onClick={() => aoEscolher(item.id)} data-testid={item.testId}>
            <Icone acao={item.acao} />
            {item.titulo}
          </Item>
        ))}
        {sair ? (
          <>
            <DropdownMenuSeparator />
            <Item onClick={() => aoEscolher(sair.id)} className="text-red-600">
              <Icone acao="sair" />
              {sair.titulo}
            </Item>
          </>
        ) : null}
        {versao ? (
          <div className="px-2 pb-1 pt-1.5 text-[11px] text-[color:var(--ds-texto-2)]" data-testid="versao-do-app">
            {versao}
          </div>
        ) : null}
      </Conteudo>
    </DropdownMenu>
  );
}
