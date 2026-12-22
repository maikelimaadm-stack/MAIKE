import React from "react";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useMenuDoBotao } from "@/components/navigation/useMenuDoBotao";
import { iconeDaAcao } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

/** @type {React.ComponentType<any>} */ const Item = DropdownMenuItem;
/** @type {React.ComponentType<any>} */ const Rotulo = DropdownMenuLabel;
/** @type {React.ComponentType<any>} */ const Conteudo = DropdownMenuContent;
/** @type {React.ComponentType<any>} */ const Sub = DropdownMenuSub;
/** @type {React.ComponentType<any>} */ const AbreSub = DropdownMenuSubTrigger;
/** @type {React.ComponentType<any>} */ const ConteudoSub = DropdownMenuSubContent;
/** @type {React.ComponentType<any>} */ const Marcada = DropdownMenuCheckboxItem;
/** @type {React.ComponentType<any>} */ const GrupoUm = DropdownMenuRadioGroup;
/** @type {React.ComponentType<any>} */ const OpcaoUm = DropdownMenuRadioItem;

/** @param {{ acao?: string }} p */
function Icone({ acao }) {
  const Desenho = acao ? iconeDaAcao(/** @type {any} */ (acao)) : null;
  return Desenho ? <Desenho className="w-3 h-3 mr-2" aria-hidden /> : null;
}

/**
 * D-PROD-649 — o menu do avatar no computador e no tablet, desenhado a partir do MESMO descritor da folha do celular
 * (`montarMenuDaConta`). As peças e as classes são as de antes (D-PROD-564); só a origem dos itens mudou.
 *
 * Abre do pé do menu lateral: a inicial e o nome de quem está na conta (recolhido, só a inicial), com o menu subindo.
 * No iPad o menu é o do sistema (D-PROD-722): Trocar empresa e Tema abrem as opções num segundo menu do sistema.
 *
 * @param {{
 *   grupos: import("@/lib/conta/menuDaConta").ItemDaConta[],
 *   aoEscolher: (id: string) => void,
 *   inicial: string,
 *   tituloDoBotao: string,
 *   versao: string|null,
 *   alerta?: boolean,
 * }} props
 */
export default function MenuDaContaSuspenso({ grupos, aoEscolher, inicial, tituloDoBotao, versao, alerta = false }) {
  const [perfil, ...outrosDoPerfil] = grupos.find((g) => g.id === "grupo-perfil")?.filhos ?? [];
  const sair = grupos.find((g) => g.id === "grupo-sair")?.filhos?.[0];
  const meio = grupos.filter((g) => g.id !== "grupo-perfil" && g.id !== "grupo-sair");

  const menu = useMenuDoBotao({
    titulo: tituloDoBotao,
    aoEscolher,
    itens: grupos.map((g) => ({
      ...g,
      filhos: g.filhos?.map((f) => ({ ...f, titulo: f.id === perfil?.id ? t("settings.minhaConta", "Minha conta") : f.valor ? `${f.titulo}: ${f.valor}` : f.titulo })),
    })),
  });

  /** @param {any} item */
  const linha = (item) => {
    const s = item.suspenso;
    if (s) {
      return (
        <Sub key={item.id}>
          <AbreSub className="text-xs" data-testid={item.testId}>
            <Icone acao={item.acao} />
            <span className="min-w-0 flex-1 truncate">{item.titulo}</span>
            {s.tipo === "escolher" && item.valor ? <span className="text-[11px] text-slate-500">{item.valor}</span> : null}
          </AbreSub>
          {s.tipo === "escolher" ? (
            <ConteudoSub className="w-40">
              <GrupoUm value={s.marcado || ""} onValueChange={(/** @type {string} */ id) => aoEscolher(id)} data-testid={s.testId}>
                {s.opcoes.map((o) => (
                  <OpcaoUm key={o.id} value={o.id} className="text-xs" data-testid={o.id.replace(":", "-")}>
                    {o.rotulo}
                  </OpcaoUm>
                ))}
              </GrupoUm>
            </ConteudoSub>
          ) : (
            <ConteudoSub className="w-56" data-testid={s.testId}>
              {s.opcoes.map((o) => (
                <Marcada
                  key={o.id}
                  checked={o.id === s.marcado}
                  onSelect={() => aoEscolher(o.id)}
                  className="text-xs"
                  data-testid={o.id.replace(":", "-")}>
                  {o.rotulo}
                </Marcada>
              ))}
            </ConteudoSub>
          )}
        </Sub>
      );
    }
    const contador = item.id === "sincronizacao" && item.valor ? String(item.valor).split(" ")[0] : null;
    return (
      <Item key={item.id} onClick={() => aoEscolher(item.id)} className="text-xs" data-testid={item.testId}>
        <Icone acao={item.acao} />
        {item.titulo}
        {contador ? (
          <span
            className={`ml-auto rounded-full px-1.5 text-[10px] font-semibold ${alerta ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}
            title={t("settings.aguardandoEnvio", "Aguardando envio")}>
            {contador}
          </span>
        ) : null}
      </Item>
    );
  };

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
                  <span className="block truncate text-slate-500 font-normal">{/** @type {any} */ (perfil).email}</span>
                </span>
              </div>
            </Rotulo>
            <DropdownMenuSeparator />
            <Item onClick={() => aoEscolher(perfil.id)} className="text-xs" data-testid={/** @type {any} */ (perfil).testId}>
              <Icone acao={/** @type {any} */ (perfil).acao} />
              {t("settings.minhaConta", "Minha conta")}
            </Item>
            {outrosDoPerfil.map((item) => (
              <Item key={item.id} onClick={() => aoEscolher(item.id)} className="text-xs" data-testid={/** @type {any} */ (item).testId}>
                <Icone acao={/** @type {any} */ (item).acao} />
                {item.titulo}
              </Item>
            ))}
          </>
        ) : null}
        {meio.map((grupo) =>
          grupo.titulo && !grupo.filhos?.some((f) => /** @type {any} */ (f).suspenso) && grupo.id !== "grupo-sistema" ? (
            // Grupo de links (Ajuda): um submenu no computador.
            <Sub key={grupo.id}>
              <AbreSub className="text-xs" data-testid={/** @type {any} */ (grupo).testId}>
                <Icone acao="ajuda" />
                <span className="min-w-0 flex-1">{grupo.titulo}</span>
              </AbreSub>
              <ConteudoSub className="w-56">
                {(grupo.filhos ?? []).map((f) => (
                  <Item key={f.id} className="text-xs" data-testid={/** @type {any} */ (f).testId} onSelect={() => aoEscolher(f.id)}>
                    <Icone acao={/** @type {any} */ (f).acao} />
                    {f.titulo}
                  </Item>
                ))}
              </ConteudoSub>
            </Sub>
          ) : (
            <React.Fragment key={grupo.id}>{(grupo.filhos ?? []).map(linha)}</React.Fragment>
          ),
        )}
        {sair ? (
          <>
            <DropdownMenuSeparator />
            <Item onClick={() => aoEscolher(sair.id)} className="text-xs text-red-600">
              <Icone acao="sair" />
              {sair.titulo}
            </Item>
          </>
        ) : null}
        {versao ? (
          <div className="px-2 pb-1 pt-1.5 text-[10px] text-slate-400" data-testid="versao-do-app">
            {versao}
          </div>
        ) : null}
      </Conteudo>
    </DropdownMenu>
  );
}
