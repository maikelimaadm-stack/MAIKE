import React from "react";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { useCelular } from "@/components/common/MobileSheet";
import PainelSelecao from "@/components/common/PainelSelecao";
import { textoDeLinha } from "@/components/cadastro/base1/B1MenuDeEscolha";
import B1Escolha from "@/components/cadastro/base1/B1Escolha";
import { B1ValorEscolha } from "@/components/cadastro/base1/B1Linha";
import { t } from "@/lib/i18n";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const ChevronDown = ICONE_DO_CONTROLE.setaAbaixo.web;
const Search = ICONE_DA_ACAO.buscar.web;
const X = ICONE_DA_ACAO.fechar.web;

/** Texto de um nó React (filhos de `<option>`). */
function textoDe(no) {
  if (no == null || typeof no === "boolean") return "";
  if (typeof no === "string" || typeof no === "number") return String(no);
  if (Array.isArray(no)) return no.map(textoDe).join("");
  if (React.isValidElement(no)) return textoDe(/** @type {any} */ (no.props).children);
  return "";
}

/** Lê `<option value>` dos filhos, inclusive listas vindas de `.map`. */
function opcoesDe(children) {
  const lista = [];
  React.Children.forEach(children, (filho) => {
    if (!React.isValidElement(filho)) return;
    const props = /** @type {any} */ (filho.props);
    if (filho.type === "option") {
      const label = textoDe(props.children);
      lista.push({ value: String(props.value ?? label), label, disabled: Boolean(props.disabled) });
    } else if (filho.type === React.Fragment || filho.type === "optgroup") {
      lista.push(...opcoesDe(props.children));
    }
  });
  return lista;
}

/**
 * `<select>` dos formulários Base1. Mesma API do `<select>`: `value`, `onChange(e)`.
 * Desktop/tablet: o mesmo painel das outras listas, logo abaixo do campo (D-PROD-106).
 * Celular (modelo de linhas): o valor é a peça `B1ValorEscolha` e quem abre é a peça única de escolha (`B1Escolha`):
 * menu colado no campo (✓ na escolhida, "Pesquisar" no topo) e a lista em folha. No app do iPhone, o menu e a lista
 * do sistema (R16); o app que só traz a lista do sistema abre a lista do sistema.
 *
 * Como o campo de escolha do motor (`AutocompleteGenerico`, D-PROD-172), quando pedido:
 * `pesquisa="sempre"` põe "Pesquisar…" em qualquer lista; `semOpcaoVazia` tira da lista a opção de valor vazio
 * ("— Escolha —", "— Nenhum —") e, se ela existia, põe o ✕ "Limpar" no campo (no celular, "Limpar seleção" dentro
 * do menu e da lista, só no campo opcional); `maiusculas` mostra as opções em
 * MAIÚSCULAS, como o valor no campo (só no computador; no celular o texto segue o modelo de linhas).
 * `pesquisa="sempre"` também só muda o computador: no celular o menu já traz "Pesquisar" com 2 opções ou mais.
 *
 * @param {React.SelectHTMLAttributes<HTMLSelectElement> & { children?: React.ReactNode, pesquisa?: 'sempre',
 *   semOpcaoVazia?: boolean, maiusculas?: boolean }} props
 */
export default function B1Select(props) {
  const celular = useCelular();
  const { value, onChange, children, className, disabled, id, pesquisa = undefined, semOpcaoVazia = false, maiusculas = false } = props;
  // Atributos data-* (ex.: data-status) seguem para o botão, como iam para o <select>.
  const dataAttrs = Object.fromEntries(Object.entries(props).filter(([k]) => k.startsWith("data-")));
  const [aberto, setAberto] = React.useState(false);
  const [busca, setBusca] = React.useState("");
  const botao = React.useRef(/** @type {HTMLButtonElement | null} */ (null));
  const buscaRef = React.useRef(/** @type {HTMLInputElement | null} */ (null));
  // Desktop/tablet: com a lista aberta e sem pesquisa, o foco fica no botão do campo; ↑ ↓ Enter vão para o
  // painel por aqui (como o AutocompleteGenerico), senão a lista não se escolhe pelo teclado (D-PROD-222).
  const controlePainel = React.useRef(/** @type {null | { tecla: (e: React.KeyboardEvent) => void }} */ (null));
  const ancora = React.useCallback(() => botao.current?.closest(".mg-field, [data-b1-linha], .mk-sel-campo") ?? botao.current, []);
  // Aberta pelo clique ou por uma letra, a pesquisa dentro do campo recebe o foco no mesmo ciclo (não
  // num quadro depois): com o foco já nela, o painel que acabou de fechar não o puxa de volta para o
  // campo anterior — o que fechava esta lista recém-aberta (`focoFicaOndeEsta`). Aberta por Enter/↓,
  // o foco fica no botão do campo (D-PROD-222).
  const focarBuscaAoAbrir = React.useRef(false);
  React.useEffect(() => {
    if (!aberto) return;
    if (focarBuscaAoAbrir.current && !celular && !disabled) buscaRef.current?.focus();
    focarBuscaAoAbrir.current = false;
  }, [aberto, celular, disabled]);

  const opcoes = opcoesDe(children);
  const atual = opcoes.find((o) => o.value === String(value ?? ""));
  // "SELECIONE" com valor-sentinela (ex.: `__VAZIO__`) também é vazio para o campo: o rótulo faz o papel de
  // marcador e o texto não fica por cima dele (D-PROD-165). Na lista ele continua, para poder limpar.
  const vazio = !atual || atual.value === "" || /^selecione/i.test(atual.label.trim());
  // Fora da lista só o "Selecione…" (ou opção vazia sem rótulo). Uma opção vazia
  // com nome — ex.: "SEM VÍNCULO" — é uma escolha válida.
  const reais = opcoes.filter((o) => o.value !== "" || (!semOpcaoVazia && o.label.trim() !== "" && !/^selecione/i.test(o.label.trim())));
  const pesquisavel = pesquisa === "sempre" || reais.length > 8;
  // Sempre permite limpar pelo ✕ quando o select tem opção vazia ("").
  const aceitaVazio = opcoes.some((o) => o.value === "");
  const rotulo =
    (aberto && botao.current?.closest(".mg-field, [data-b1-linha]")?.querySelector("label")?.textContent?.replace(/\s*\*\s*$/, "").trim()) ||
    props["aria-label"] ||
    t("common.selecione", "Selecione");
  const escolher = (v) => {
    setAberto(false);
    onChange?.(/** @type {any} */ ({ target: { value: v }, currentTarget: { value: v } }));
  };
  const marcado = atual && reais.some((o) => o.value === atual.value) ? atual.value : null;
  // Celular: quem abre o menu e a lista é a peça única de escolha (`B1Escolha`): no app do iPhone, o menu e a lista
  // do sistema (R16); o app que só traz a lista do sistema abre a lista do sistema; no resto, o menu e a lista da página.
  const limpar =
    aceitaVazio && !vazio && !disabled ? (
      <button
        type="button"
        data-limpar="campo" aria-label={t("common.limpar", "Limpar")}
        title={t("common.limpar", "Limpar")}
        onClick={(e) => {
          e.stopPropagation();
          escolher("");
        }}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 z-[2] inline-flex h-6 w-6 items-center justify-center rounded-full text-[#373733] hover:bg-slate-200/60"
      >
        <X className="w-4 h-4" aria-hidden />
      </button>
    ) : null;
  // Desktop/tablet (D-PROD-106): o mesmo painel das outras listas, logo abaixo do campo,
  // com pesquisa direta dentro do próprio campo quando aberto.
  if (!celular) {
    const abrirComBusca = (inicial = "") => {
      setBusca(inicial);
      // Já aberta (por Enter/↓, com o foco no campo): a letra digitada leva o foco para a pesquisa agora,
      // senão as próximas letras voltariam ao campo e trocariam a busca em vez de completá-la.
      if (aberto) {
        if (!disabled) buscaRef.current?.focus();
        return;
      }
      focarBuscaAoAbrir.current = true;
      setAberto(true);
    };
    return (
      <PainelSelecao
        open={aberto}
        onOpenChange={(v) => {
          setAberto(v);
          if (!v) setBusca("");
        }}
        ancora={ancora}
        itens={reais.map((o) => ({ value: o.value, label: o.label, texto: o.label, disabled: o.disabled }))}
        valor={String(value ?? "")}
        onEscolher={escolher}
        pesquisavel={pesquisavel}
        buscaExterna={busca}
        onBuscaChange={setBusca}
        semCaixaBusca
        rotulo={props["aria-label"] || t("common.opcoes", "opções")}
        className={maiusculas ? "b1-maiusculas" : undefined}
        controleRef={controlePainel}
      >
        <div className="relative mk-sel-campo w-full">
          <button
            ref={botao}
            id={id}
            type="button"
            role="combobox"
            aria-expanded={aberto}
            aria-haspopup="listbox"
            aria-label={props["aria-label"]}
            disabled={disabled}
            className={`${className ?? ""} b1-select-btn`}
            value={String(value ?? "")}
            {...dataAttrs}
            {...(vazio && !aberto ? { "data-placeholder": "" } : {})}
            onClick={() => {
              if (aberto) {
                setAberto(false);
                setBusca("");
              } else {
                abrirComBusca("");
              }
            }}
            onKeyDown={(e) => {
              if (aberto && controlePainel.current && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter")) {
                controlePainel.current.tecla(e);
                return;
              }
              if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setBusca("");
                setAberto(true);
                return;
              }
              if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
                e.preventDefault();
                abrirComBusca(e.key);
              }
            }}
          >
            <span className="b1-select-btn__v">{aberto ? "" : vazio ? "" : atual.label}</span>
            {aberto && pesquisavel ? <Search aria-hidden className="b1-select-btn__c" /> : <ChevronDown aria-hidden className="b1-select-btn__c" />}
          </button>
          {aberto && !disabled ? (
            <input
              ref={buscaRef}
              type="text"
              className="b1-select-busca-inline"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder={!vazio ? String(atual.label) : ""}
              aria-label={t("common.pesquisar", "Pesquisar {{rotulo}}", { rotulo })}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter") {
                  controlePainel.current?.tecla(e);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setAberto(false);
                  setBusca("");
                  botao.current?.focus();
                }
              }}
            />
          ) : null}
          {aberto && busca && !disabled ? (
            <button
              type="button"
              data-limpar="pesquisa" aria-label={t("common.limparPesquisa", "Limpar pesquisa")}
              title={t("common.limparPesquisa", "Limpar pesquisa")}
              onClick={(e) => {
                e.stopPropagation();
                setBusca("");
                buscaRef.current?.focus();
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 z-[2] inline-flex h-6 w-6 items-center justify-center rounded-full text-[#373733] hover:bg-slate-200/60"
            >
              <X className="w-4 h-4" aria-hidden />
            </button>
          ) : limpar}
        </div>
      </PainelSelecao>
    );
  }

  // Celular: a escolha (menu + lista com pesquisa) é a peça única do sistema (`B1Escolha`), a mesma do "Adicionar máquina".
  return (
    <>
      {/* O valor de escolha é a peça única do modelo (`B1ValorEscolha`): valor + setinha. Limpar é por dentro da lista. */}
      <B1ValorEscolha
        ref={botao}
        id={id}
        role="combobox"
        aria-expanded={aberto}
        aria-haspopup="menu"
        aria-label={props["aria-label"]}
        aria-invalid={props["aria-invalid"]}
        aria-describedby={props["aria-describedby"]}
        data-testid={props["data-testid"]}
        disabled={disabled}
        texto={vazio ? "" : textoDeLinha(atual.label)}
        onClick={() => setAberto(true)}
      />
      <B1Escolha
        aberto={aberto}
        onFechar={() => setAberto(false)}
        ancora={() => botao.current?.closest(".mg-field, [data-b1-linha]") ?? botao.current}
        titulo={rotulo}
        valor={marcado}
        opcoes={reais.map((o) => ({ id: o.value, rotulo: o.label, desativada: o.disabled }))}
        onEscolher={escolher}
        textoVazio={t("common.nenhumaOpcao", "Nenhuma opção")}
        // Campo opcional com valor: "Limpar seleção" dentro do menu e da lista. Se a opção vazia tem nome próprio
        // ("Sem vínculo"), ela já está na lista e é por ela que se limpa.
        aoLimpar={aceitaVazio && !vazio && !disabled && !reais.some((o) => o.value === "") ? () => escolher("") : null}
      />
    </>
  );
}
