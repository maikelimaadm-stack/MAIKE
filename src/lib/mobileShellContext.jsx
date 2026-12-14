import React from "react";

/**
 * Ponte entre o shell do celular (`Layout`) e o chrome Base1 da tela aberta.
 *
 * No celular o cabeçalho do `Layout` mostra o nome da tela, troca para o nome do
 * registro durante a edição e o botão voltar fecha o registro antes de sair da
 * tela. A barra inferior some enquanto um registro está aberto, porque o
 * registro usa o rodapé para a navegação ‹ n/N ›. Quem sabe disso é o chrome;
 * quem desenha é o `Layout`.
 *
 * D-PROD-491: a lista também publica o menu "⋯" dela; o `Layout` o põe no cabeçalho (no iPhone, o menu do sistema).
 *
 * @typedef {{ editing: boolean, title?: string, subtitle?: string, onBack?: () => void, formId?: string, saving?: boolean, permissaoExplicita?: boolean, acoes?: MobileShellAcao[] }} MobileShellRecord
 * @typedef {{ key: string, label: string, icon?: React.ReactNode, disabled?: boolean, onSelect: () => void }} MobileShellAcao
 * @typedef {import("@/lib/nativo/topoNativoIos").ItemDeMenu} ItemDeMenu
 * @typedef {{ itens: ItemDeMenu[], aoEscolher: (id: string) => void, iconeDe?: (id: string) => React.ReactNode }} MobileShellMenu
 * @typedef {{ aberta: boolean, ativa: boolean, alternar: () => void }} MobileShellBusca
 * @typedef {{ rotulo: string, acao: "novo", aoTocar: () => void }} MobileShellAcaoDoTopo
 * @typedef {{ listChrome: boolean, record: MobileShellRecord | null, menu?: MobileShellMenu | null, busca?: MobileShellBusca | null, acaoDoTopo?: MobileShellAcaoDoTopo | null }} MobileShellState
 */

const noop = () => {};

const MobileShellContext = React.createContext({
  /** @type {MobileShellState} */
  state: { listChrome: false, record: null, menu: null, busca: null },
  /** @type {(patch: Partial<MobileShellState>) => void} */
  publish: noop,
});

/** @param {{ children: React.ReactNode }} props */
export function MobileShellProvider({ children }) {
  const [state, setState] = React.useState(/** @type {MobileShellState} */ ({ listChrome: false, record: null, menu: null, busca: null }));
  const publish = React.useCallback((patch) => {
    setState((prev) => {
      const next = { ...prev, ...patch };
      if (next.listChrome === prev.listChrome && next.record === prev.record && next.menu === prev.menu && next.busca === prev.busca && next.acaoDoTopo === prev.acaoDoTopo) return prev;
      return next;
    });
  }, []);
  const value = React.useMemo(() => ({ state, publish }), [state, publish]);
  return <MobileShellContext.Provider value={value}>{children}</MobileShellContext.Provider>;
}

/** Estado publicado pela tela aberta — lido pelo `Layout`. */
export function useMobileShellState() {
  return React.useContext(MobileShellContext).state;
}

/**
 * Publicado pelo `CadastroListaChrome`. `record` nulo = lista (tabela/cards).
 * `onBack` vai por ref para não republicar a cada render.
 *
 * @param {{ editing: boolean, title?: string, subtitle?: string, onBack?: () => void, formId?: string, saving?: boolean, permissaoExplicita?: boolean, acoes?: MobileShellAcao[] } | null} record
 */
export function usePublishMobileShell(record) {
  const { publish } = React.useContext(MobileShellContext);
  const backRef = React.useRef(record?.onBack);
  backRef.current = record?.onBack;

  const open = Boolean(record);
  const editing = Boolean(record?.editing);
  const title = record?.title ?? "";
  const subtitle = record?.subtitle ?? "";
  const formId = record?.formId ?? "";
  const saving = Boolean(record?.saving);
  // A tela já mostra o ✓ só a quem o servidor aceita: o Layout não reaplica a leitura do texto.
  const permissaoExplicita = Boolean(record?.permissaoExplicita);
  // Ações ao lado do ✓ (ex.: Anexos): o array muda a cada render; publica só
  // quando a lista de chaves muda, e o clique lê a versão atual pelo ref.
  const acoesRef = React.useRef(record?.acoes ?? []);
  acoesRef.current = record?.acoes ?? [];
  const chavesAcoes = (record?.acoes ?? []).map((a) => `${a.key}:${a.disabled ? 1 : 0}`).join("|");

  React.useEffect(() => {
    publish({ listChrome: true });
    return () => publish({ listChrome: false, record: null });
  }, [publish]);

  React.useEffect(() => {
    publish({
      record: open
        ? {
            editing,
            title,
            subtitle,
            formId,
            saving,
            permissaoExplicita,
            onBack: () => backRef.current?.(),
            acoes: acoesRef.current.map((a) => ({
              ...a,
              onSelect: () => acoesRef.current.find((atual) => atual.key === a.key)?.onSelect(),
            })),
          }
        : null,
    });
  }, [publish, open, editing, title, subtitle, formId, saving, permissaoExplicita, chavesAcoes]);
}

/**
 * D-PROD-491 — o menu "⋯" da tela aberta, para o cabeçalho do celular. `null` = a tela não tem menu agora.
 * Publica só quando os itens mudam; a escolha e os ícones da página leem a versão atual pelo ref.
 *
 * @param {{ itens: ItemDeMenu[], aoEscolher: (id: string) => void, icones?: Record<string, React.ReactNode> } | null} menu
 */
export function usePublishMenuDaTela(menu) {
  const { publish } = React.useContext(MobileShellContext);
  const atual = React.useRef(menu);
  atual.current = menu;
  const chave = menu && menu.itens.length ? JSON.stringify(menu.itens) : "";

  React.useEffect(() => {
    if (!chave) return undefined;
    publish({
      menu: {
        itens: JSON.parse(chave),
        aoEscolher: (id) => atual.current?.aoEscolher(id),
        iconeDe: (id) => atual.current?.icones?.[id] ?? null,
      },
    });
    return () => publish({ menu: null });
  }, [publish, chave]);
}

/**
 * D-PROD-507 — a lupa da tela aberta, para o cabeçalho do celular (ao lado do ⚡). `null` = a tela não tem busca.
 * `aberta`: o campo está à vista; `ativa`: há uma busca aplicada. O toque lê a versão atual pelo ref.
 *
 * @param {{ aberta: boolean, ativa: boolean, alternar: () => void } | null} busca
 */
export function usePublishBuscaDaTela(busca) {
  const { publish } = React.useContext(MobileShellContext);
  const atual = React.useRef(busca);
  atual.current = busca;
  const existe = Boolean(busca);
  const aberta = Boolean(busca?.aberta);
  const ativa = Boolean(busca?.ativa);

  React.useEffect(() => {
    if (!existe) return undefined;
    publish({ busca: { aberta, ativa, alternar: () => atual.current?.alternar() } });
    return () => publish({ busca: null });
  }, [publish, existe, aberta, ativa]);
}

/**
 * D-PROD-568 — o botão de ação da tela aberta no cabeçalho do celular (ex.: o "+" de "Nova atividade" na tela
 * Atividades, que não é uma lista do motor). No iPhone a barra do sistema o desenha pelo `data-topo-simbolo`.
 * `null` = a tela não tem o botão agora. O toque lê a versão atual pelo ref.
 *
 * @param {{ rotulo: string, acao: "novo", aoTocar: () => void } | null} acao
 */
export function usePublishAcaoDoTopo(acao) {
  const { publish } = React.useContext(MobileShellContext);
  const atual = React.useRef(acao);
  atual.current = acao;
  const rotulo = acao?.rotulo ?? "";
  const tipo = acao?.acao ?? "novo";

  React.useEffect(() => {
    if (!rotulo) return undefined;
    publish({ acaoDoTopo: { rotulo, acao: tipo, aoTocar: () => atual.current?.aoTocar() } });
    return () => publish({ acaoDoTopo: null });
  }, [publish, rotulo, tipo]);
}
