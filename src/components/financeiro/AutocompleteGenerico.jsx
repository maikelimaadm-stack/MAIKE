import React, { useState, useRef, useCallback, useMemo, useEffect } from "react";
import { Check, ChevronDown, Plus, Search, X } from "lucide-react";
import { useCelular } from "@/components/common/MobileSheet";
import B1Escolha from "@/components/cadastro/base1/B1Escolha";
import { textoDeLinha } from "@/components/cadastro/base1/B1MenuDeEscolha";
import { ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";

const ChevronsUpDown = ICONE_DO_CONTROLE.escolher.web;
import { textoDoNo } from "@/lib/nativo/listaDoSistema";
import PainelSelecao from "@/components/common/PainelSelecao";
import { B1ValorEscolha } from "@/components/cadastro/base1/B1Linha";
import { t } from "@/lib/i18n";
import { semVerboDeBusca } from "@/lib/i18n/frases";

const porNome = (displayField) => (a, b) =>
  String(a?.[displayField] || "").localeCompare(String(b?.[displayField] || ""), "pt-BR", { numeric: true, sensitivity: "base" });

/**
 * Campo de escolha num cadastro (Setor, Marca, Categoria…).
 *
 * - Celular (modelo de linhas): o valor é a peça `B1ValorEscolha` e quem abre é a peça única de escolha
 *   (`B1Escolha`): menu colado no campo e a lista em folha, com a pesquisa e o "novo".
 * - Desktop/tablet (D-PROD-106): o campo inteiro abre o `PainelSelecao` logo
 *   abaixo dele — pesquisa em cima, lista no visual da lista de Marca, "+ Novo"
 *   embaixo. Digitar com o campo focado já abre com a pesquisa preenchida.
 */
export default function AutocompleteGenerico({
  items,
  value,
  onChange,
  // Já usado como `${className || ''}` no corpo: o default não muda render.
  className = "",
  placeholder = t("finance.buscar", "Buscar..."),
  displayField = "nome",
  searchFields = ["nome"],
  // Opcionais: o corpo já guarda com `renderItem ? …` e `renderSubtext &&`.
  // Sem o default, o tipo inferido os tornava obrigatórios em todo call site.
  renderItem = null,
  renderSubtext = null,
  inputClassName = "",
  disabled = false,
  readOnly = false,
  uppercaseDisplay = true,
  // Botão + para cadastrar um item novo sem sair do formulário (D-PROD-95).
  // Recebe o texto pesquisado, para já sugerir o nome.
  onCreateNew = undefined,
  createNewLabel = t("common.cadastrarNovo", "Cadastrar novo")
}) {
  const [open, setOpen] = useState(false);
  const [busca, setBusca] = useState("");
  const wrapperRef = useRef(null);
  const inputRef = useRef(null);
  const celular = useCelular();
  const [rotuloCelular, setRotuloCelular] = useState("");

  const itemSelecionado = items.find((item) => item.id === value);
  const ordenados = useMemo(() => [...items].sort(porNome(displayField)), [items, displayField]);

  const handleSelect = useCallback((item) => {
    if (disabled || readOnly) return;
    onChange(item.id);
    setOpen(false);
  }, [onChange, disabled, readOnly]);

  const criarNovo = (termo) => {
    setOpen(false);
    onCreateNew?.(String(termo || "").trim());
  };

  const controlePainel = useRef(null);
  // O foco marcado para o próximo quadro vale só enquanto a lista está aberta. Se a escolha vem antes dele, o foco
  // atrasado voltava para este campo e fechava a lista que a pessoa tinha acabado de abrir em outro.
  const focoPendente = useRef(0);
  useEffect(() => (open ? () => cancelAnimationFrame(focoPendente.current) : undefined), [open]);
  // Desktop/tablet: o campo inteiro (o `.mg-field`) é a âncora do painel.
  const ancora = useCallback(() => wrapperRef.current?.closest(".mg-field, [data-b1-linha]") ?? wrapperRef.current, []);
  // Nome da lista = nome do campo ("Setor"), como no design; sem campo, sai do texto de busca.
  const rotuloDoCampo = () => {
    const doCampo = wrapperRef.current?.closest(".mg-field, [data-b1-linha], .cadastro-b1-form-field")?.querySelector("label")?.textContent || "";
    return doCampo.replace(/\s*\*\s*$/, "").trim() || semVerboDeBusca(placeholder) || t("common.opcoes", "opções");
  };

  // Celular (D-PROD-161): a folha é modal (`aria-modal`). Ao abrir, o foco
  // entra nela (opção marcada ou a primeira — botão, não abre teclado
  // virtual); ao fechar, volta ao campo se ficou perdido (a opção sumiu).
  const listaCelularRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const focoNaFolhaRef = useRef(false);
  useEffect(() => {
    if (!celular) return;
    if (open) {
      const lista = listaCelularRef.current;
      const alvo = lista?.querySelector('[role="option"][aria-selected="true"]') || lista?.querySelector('[role="option"]');
      if (alvo instanceof HTMLElement) {
        alvo.focus({ preventScroll: true });
        focoNaFolhaRef.current = true;
      }
      return;
    }
    if (!focoNaFolhaRef.current) return;
    focoNaFolhaRef.current = false;
    const ativo = document.activeElement;
    const campo = inputRef.current;
    const perdido = !ativo || ativo === document.body || !ativo.isConnected || (campo && ativo !== campo && ativo.contains(campo));
    if (perdido && campo?.isConnected) campo.focus({ preventScroll: true });
  }, [open, celular]);

  // Celular: com a folha aberta o foco está dentro dela, então o campo marca `is-open` para ficar com o visual de
  // campo aberto do design (rótulo em cima, seta escura), como no painel do desktop (D-PROD-165).
  useEffect(() => {
    if (!celular) return undefined;
    const campo = wrapperRef.current?.closest(".mg-field, [data-b1-linha]");
    if (!campo) return undefined;
    campo.classList.toggle("is-open", open);
    return () => campo.classList.remove("is-open");
  }, [open, celular]);

  // Celular: quem abre é a peça única de escolha (`B1Escolha`), com a mesma ordem, a mesma pesquisa (os mesmos
  // campos) e o mesmo "novo"; no app do iPhone, o menu e a lista do sistema (R16, D-PROD-485).
  if (celular) {
    // A pesquisa (pelos mesmos campos, em `busca`) e o teto de linhas desenhadas são da peça de escolha.
    const encontrados = [...items].sort(porNome(displayField));
    const abrir = () => {
      if (disabled || readOnly) return;
      const rotulo = wrapperRef.current?.closest(".mg-field, [data-b1-linha], .cadastro-b1-form-field")?.querySelector("label")?.textContent || "";
      setRotuloCelular(rotulo.replace(/\s*\*\s*$/, "").trim() || semVerboDeBusca(placeholder));
      setOpen(true);
    };
    const titulo = rotuloCelular || t("common.selecione", "Selecione");
    return (
      <span ref={/** @type {any} */ (wrapperRef)} className="b1l__embrulho">
        {/* O valor de escolha é a peça única do modelo (`B1ValorEscolha`): valor + setinha. Limpar é por dentro da lista. */}
        <B1ValorEscolha
          ref={/** @type {any} */ (inputRef)}
          role="combobox"
          onClick={abrir}
          onKeyDown={(/** @type {React.KeyboardEvent} */ e) => {
            if ((e.key === "Backspace" || e.key === "Delete") && itemSelecionado && !disabled && !readOnly) {
              e.preventDefault();
              onChange("");
            }
          }}
          disabled={disabled}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={titulo}
          texto={itemSelecionado ? textoDeLinha(String(itemSelecionado[displayField] || "")) : ""}
          vazio={placeholder}
        />
        {/* A escolha (menu + lista com pesquisa) é a peça única do sistema, a mesma do "Adicionar máquina". */}
        <B1Escolha
          aberto={open}
          onFechar={() => setOpen(false)}
          ancora={() => wrapperRef.current?.closest(".mg-field, [data-b1-linha]") ?? wrapperRef.current}
          titulo={titulo}
          valor={itemSelecionado ? String(itemSelecionado.id) : null}
          opcoes={encontrados.map((item) => ({
            id: String(item.id),
            rotulo: (renderItem ? textoDoNo(renderItem(item)).trim() : "") || String(item?.[displayField] ?? ""),
            detalhe: renderSubtext ? textoDoNo(renderSubtext(item)).trim() : null,
            busca: searchFields.map((f) => (item?.[f] != null ? String(item[f]) : "")).join(" "),
          }))}
          onEscolher={(id) => {
            const item = items.find((i) => String(i.id) === id);
            if (item) handleSelect(item);
          }}
          textoVazio={t("common.nenhumRegistroEncontrado", "Nenhum registro encontrado")}
          acao={onCreateNew ? { rotulo: createNewLabel, onAcao: (t) => criarNovo(t) } : undefined}
          aoLimpar={!disabled && !readOnly ? () => onChange("") : null}
        />
      </span>);
  }

  const bloqueado = disabled || readOnly;
  const abrirDesktop = (semente = "") => {
    if (bloqueado) return;
    setBusca(semente);
    setOpen(true);
    cancelAnimationFrame(focoPendente.current);
    focoPendente.current = requestAnimationFrame(() => inputRef.current?.focus());
  };
  const textoBusca = (item) => searchFields.map((f) => item?.[f]).filter((v) => v != null && v !== "").join(" ");
  const itensPainel = ordenados.map((item) => ({
    value: item.id,
    label: renderItem ? renderItem(item) : item[displayField],
    texto: textoBusca(item) || String(item?.[displayField] ?? ""),
    sub: renderSubtext ? renderSubtext(item) : null
  }));

  return (
    <PainelSelecao
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) setBusca("");
      }}
      ancora={ancora}
      controleRef={controlePainel}
      itens={itensPainel}
      valor={value ?? null}
      onEscolher={(id) => {
        const item = items.find((i) => i.id === id);
        if (item) handleSelect(item);
      }}
      buscaExterna={busca}
      onBuscaChange={setBusca}
      semCaixaBusca
      rotulo={rotuloDoCampo()}
      onCriarNovo={onCreateNew && !bloqueado ? criarNovo : undefined}
      rotuloNovo={createNewLabel}
      vazio={items.length ? t("finance.nenhumItem", "Nenhum item") : t("finance.nenhumaOpcaoDisponivel", "Nenhuma opção disponível")}>
      <div
        ref={wrapperRef}
        className={`relative mk-sel-campo ${className || ''}`}
        onClick={() => (open ? setOpen(false) : abrirDesktop(""))}>
        <input
          ref={inputRef}
          readOnly={bloqueado}
          onChange={(e) => {
            if (bloqueado) return;
            setBusca(e.target.value);
            if (!open) setOpen(true);
          }}
          value={open ? busca : itemSelecionado ? itemSelecionado[displayField] || "" : ""}
          placeholder={open && itemSelecionado ? itemSelecionado[displayField] || "" : placeholder}
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          onKeyDown={(e) => {
            if (bloqueado) return;
            if (open && controlePainel.current && (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter")) {
              controlePainel.current.tecla(e);
              return;
            }
            if (e.key === "Enter" || e.key === "ArrowDown") {
              e.preventDefault();
              abrirDesktop("");
            } else if ((e.key === "Backspace" || e.key === "Delete") && !open && value) {
              e.preventDefault();
              onChange("");
            } else if (!open && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
              e.preventDefault();
              abrirDesktop(e.key);
            }
          }}
          className={`flex w-full bg-transparent pr-10 h-8 text-xs rounded-none outline-none ${uppercaseDisplay && !open ? 'uppercase' : ''} ${inputClassName}`}
          style={uppercaseDisplay && !open ? { textTransform: 'uppercase' } : undefined} />
        {(open ? busca : itemSelecionado) && !bloqueado ?
        <button
          type="button"
          data-limpar="campo" aria-label={t("common.limpar", "Limpar")}
          title={t("common.limpar", "Limpar")}
          onClick={(e) => {
            e.stopPropagation();
            if (open && busca) {
              setBusca("");
              inputRef.current?.focus();
            } else {
              onChange("");
            }
          }}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 z-[2] inline-flex h-6 w-6 items-center justify-center rounded-full text-[var(--ds-texto-forte)] hover:bg-[var(--ds-superficie-3)]">
            <X className="w-4 h-4" aria-hidden />
          </button> :
        <Search className="mk-ac-chev" aria-hidden />}
      </div>
    </PainelSelecao>);

}
