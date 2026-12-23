import React from "react";
import * as Popover from "@radix-ui/react-popover";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { focoFicaOndeEsta } from "./janelaUnica";
import MobileSheet, { useCelular } from "@/components/common/MobileSheet";
import { useListaDoSistema } from "@/lib/nativo/listaDoSistema";
import { B1BuscaDaLista, B1FolhaDeLista, B1OpcaoDaLista, B1OpcoesDaLista } from "@/components/cadastro/base1/B1Escolha";
import { textoDeLinha } from "@/components/cadastro/base1/B1MenuDeEscolha";
import { B1ValorEscolha } from "@/components/cadastro/base1/B1Linha";

import { achaNaPesquisa } from "@/lib/base1/pesquisaDoModelo";
import { VAZIO_DO_MODELO } from "@/lib/base1/modeloMobile";
import { t } from "@/lib/i18n";
// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const Check = ICONE_DA_ACAO.salvar.web;
const ChevronDown = ICONE_DO_CONTROLE.setaAbaixo.web;

/**
 * Campo de marcar vários do motor Base1 (D-PROD-164): no lugar das pílulas, o
 * campo mostra o que está marcado e abre a mesma janela de marcar dos filtros
 * do mapa (`mk-map-multi-popup`), ancorada ao campo inteiro e alinhada à
 * direita, no computador e no tablet. Cada opção tem a caixa de marcar à
 * direita (D-PROD-168). Opção: texto (valor = rótulo) ou `{ value, label }`.
 *
 * No celular a lista abre inteira, como toda lista de opções (D-PROD-494): no
 * app do iPhone, na lista do sistema; no resto, na folha da página aberta na
 * altura grande, com as mesmas linhas da janela (a caixa de marcar à direita).
 *
 * `maximo`: até quantas dá para marcar; ao chegar nele, as que não estão marcadas ficam desligadas (na janela, na
 * folha e na lista do sistema) até desmarcar alguma.
 * `maiusculas={false}` escreve o valor como ele é; `textoDeTodas` é o que o campo mostra com todas marcadas.
 *
 * @param {{
 *   rotulo: string,
 *   opcoes: Array<string | { value: string, label: string }>,
 *   valor: string[],
 *   onChange: (proximos: string[]) => void,
 *   disabled?: boolean,
 *   placeholder?: string,
 *   maximo?: number,
 *   maiusculas?: boolean,
 *   textoDeTodas?: string,
 *   id?: string,
 *   'aria-invalid'?: boolean,
 *   'aria-describedby'?: string,
 * }} props
 */
export default function B1MultiSelecao({
  rotulo,
  opcoes,
  valor,
  onChange,
  disabled = false,
  placeholder = "",
  maximo = undefined,
  maiusculas = true,
  textoDeTodas = "",
  id = undefined,
  "aria-invalid": ariaInvalid = undefined,
  "aria-describedby": ariaDescribedBy = undefined,
}) {
  const [open, setOpen] = React.useState(false);
  const wrapperRef = React.useRef(/** @type {HTMLDivElement | null} */ (null));
  // Fechou porque o usuário foi para outro lugar (clique ou foco fora): o foco fica onde ele foi.
  const saiuParaFora = React.useRef(false);
  const campo = React.useCallback(() => wrapperRef.current?.closest(".mg-field, [data-b1-linha]") ?? wrapperRef.current, []);
  const ancoraRef = React.useMemo(
    () => ({ current: { getBoundingClientRect: () => (campo() ?? document.body).getBoundingClientRect() } }),
    [campo],
  );
  const itens = opcoes.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  const marcados = itens.filter((o) => valor.includes(o.value));
  const todas = Boolean(textoDeTodas) && marcados.length === itens.length;
  // No limite, só dá para desmarcar: as opções fora da escolha ficam desligadas.
  const cheio = typeof maximo === "number" && valor.length >= maximo;
  const desligada = (/** @type {string} */ opcao) => disabled || (cheio && !valor.includes(opcao));
  // iPhone (app), no celular: a janela de marcar abre na lista do sistema, com a mesma marca a cada toque
  // (D-PROD-485). No resto dos celulares vale a folha inteira da página (D-PROD-494); fora do celular, a janela.
  const celular = useCelular();
  const [buscaFolha, setBuscaFolha] = React.useState("");
  const noSistema = useListaDoSistema({
    aberta: celular && open && !disabled,
    titulo: rotulo,
    opcoes: itens.map((o) => ({ id: o.value, rotulo: o.label, desativada: cheio && !valor.includes(o.value) })),
    marcados: marcados.map((o) => o.value),
    multipla: true,
    aoMarcar: (ids) => {
      // Rede de segurança do limite: as já marcadas ficam; das novas, só as que cabem.
      const cabem = typeof maximo === "number" && ids.length > maximo ? [...ids.filter((id) => valor.includes(id)), ...ids.filter((id) => !valor.includes(id))].slice(0, maximo) : ids;
      onChange(itens.filter((o) => cabem.includes(o.value)).map((o) => o.value));
    },
    aoFechar: () => setOpen(false),
  });

  // Campo aberto (como no design): `is-open` no .mg-field enquanto a janela está aberta.
  React.useEffect(() => {
    const el = wrapperRef.current?.closest(".mg-field, [data-b1-linha]");
    if (!el) return undefined;
    el.classList.toggle("is-open", open);
    if (open) saiuParaFora.current = false;
    return () => el.classList.remove("is-open");
  }, [open]);

  /** @param {string} opcao valor da opção */
  const alternar = (opcao) => {
    if (desligada(opcao)) return;
    // Mantém a ordem da lista de opções, não a ordem dos cliques.
    const proximos = valor.includes(opcao) ? valor.filter((v) => v !== opcao) : [...valor, opcao];
    onChange(itens.filter((o) => proximos.includes(o.value)).map((o) => o.value));
  };

  // As mesmas linhas na janela (computador e tablet) e na folha (celular): texto e a caixa de marcar à direita.
  const lista = (
    <div className="mk-map-multi-options">
      {itens.map((o) => (
        <label key={o.value}>
          <span>{o.label}</span>
          <input type="checkbox" checked={valor.includes(o.value)} onChange={() => alternar(o.value)} disabled={desligada(o.value)} />
        </label>
      ))}
    </div>
  );

  return (
    <Popover.Root open={open && !noSistema && !celular} onOpenChange={(o) => setOpen(disabled ? false : o)}>
      <Popover.Anchor virtualRef={/** @type {any} */ (ancoraRef)} />
      <div
        ref={wrapperRef}
        className={celular ? "b1l__embrulho" : "relative mk-sel-campo w-full"}
        onClick={() => {
          // Celular: o toque só ABRE (a folha tem o fechar dela). Assim o toque na linha, que a peça de linha repassa
          // ao campo, nunca abre e fecha na mesma hora. Computador: o campo abre e fecha a janela.
          if (!disabled) setOpen(celular ? true : (o) => !o);
        }}
      >
        {celular ? (
          // O valor de escolha é a peça única do modelo (`B1ValorEscolha`).
          <B1ValorEscolha
            id={id}
            role="combobox"
            disabled={disabled}
            aria-label={id ? undefined : rotulo}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-invalid={ariaInvalid}
            aria-describedby={ariaDescribedBy}
            texto={todas ? textoDeTodas : marcados.length ? marcados.map((o) => textoDeLinha(String(o.label))).join(", ") : ""}
            vazio={placeholder}
          />
        ) : (
          <>
            <input
              id={id}
              readOnly
              value={todas ? textoDeTodas : marcados.map((o) => o.label).join(", ")}
              placeholder={placeholder}
              disabled={disabled}
              role="combobox"
              aria-label={id ? undefined : rotulo}
              aria-haspopup="dialog"
              aria-expanded={open}
              aria-invalid={ariaInvalid}
              aria-describedby={ariaDescribedBy}
              onKeyDown={(e) => {
                if (disabled) return;
                if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
                  e.preventDefault();
                  setOpen(true);
                }
              }}
              className="flex w-full bg-transparent pr-8 h-8 text-xs rounded-none cursor-pointer outline-none"
              style={{ textTransform: maiusculas ? "uppercase" : "none" }}
            />
            <ChevronDown className="mk-ac-chev" aria-hidden />
          </>
        )}
      </div>
      <Popover.Portal>
        <Popover.Content
          align="end"
          side="bottom"
          sideOffset={5}
          collisionPadding={8}
          aria-label={rotulo}
          className="mk-map-multi-popup"
          onInteractOutside={(e) => {
            // Clique no próprio campo: quem abre e fecha é o campo.
            const el = campo();
            if (el && e.target instanceof Node && el.contains(e.target)) e.preventDefault();
            else saiuParaFora.current = true;
          }}
          onCloseAutoFocus={(e) => {
            // Fechou por clique/foco em outro lugar (ex.: outra lista): o foco fica lá, senão a outra lista fechava.
            if (saiuParaFora.current || focoFicaOndeEsta(e)) {
              saiuParaFora.current = false;
              e.preventDefault();
              return;
            }
            const alvo = /** @type {HTMLElement | null} */ (wrapperRef.current?.querySelector("input, button") ?? null);
            if (alvo) {
              e.preventDefault();
              alvo.focus();
            }
          }}
        >
          <div className="mk-map-multi-title">{rotulo}</div>
          {lista}
        </Popover.Content>
      </Popover.Portal>
      {/* Fora do campo de propósito: o toque numa linha da folha não pode chegar ao `onClick` que abre e fecha. */}
      {celular && !noSistema && open && !disabled ? (
        <MobileSheet
          className="mk-base1-sheet"
          open
          onClose={() => setOpen(false)}
          label={rotulo}
          title={rotulo}
          // Cada toque já marca; o ✓ só conclui, como o "Concluir" da lista do sistema.
          headerAction={
            <button type="button" className="mk-sheet__new mk-sheet__new--salvar" aria-label={t("common.concluir", "Concluir")} title={t("common.concluir", "Concluir")} onClick={() => setOpen(false)}>
              <Check size={22} aria-hidden />
            </button>
          }
        >
          {/* A lista é a do modelo (a mesma do "Adicionar máquina"): cartão, linhas e ✓ verde na marcada. */}
          <B1FolhaDeLista>
            <B1BuscaDaLista valor={buscaFolha} onMudar={setBuscaFolha} rotulo={rotulo} />
            <B1OpcoesDaLista rotulo={rotulo} varias vazio={VAZIO_DO_MODELO.nadaAchado}>
              {itens.filter((o) => achaNaPesquisa(o.label, buscaFolha)).map((o) => (
                <B1OpcaoDaLista caixa key={o.value} rotulo={String(o.label)} marcada={valor.includes(o.value)} desativada={desligada(o.value)} onClick={() => alternar(o.value)} />
              ))}
            </B1OpcoesDaLista>
          </B1FolhaDeLista>
        </MobileSheet>
      ) : null}
    </Popover.Root>
  );
}
