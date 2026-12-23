import React, { useCallback, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { PillBtn } from "@/components/cadastro/base1/Base1Ui";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { FiltrosDaTelaContext } from "@/components/cadastro/base1/FiltrosRapidos";
import FichaLixeira from "@/components/lixeira/FichaLixeira";
import TabelaLixeira, { chaveDaLixeira, colunasDaLixeira, textoDaLixeira, valorDaLixeira } from "@/components/lixeira/TabelaLixeira";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { nomeDoTipo, porqueNaoVolta } from "@/lib/lixeira/regrasDaLixeira";
import { avisar, confirmar } from "@/lib/maikeConfirmar";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { NA_LIXEIRA, RESTAURADOS, listarLixeiraPagina, restaurarDaLixeira } from "@/services/lixeiraService";
import { t } from "@/lib/i18n";
import AreaPermissaoExplicita from "@/components/common/PermissaoExplicita";

/** @typedef {import('@/apis/lixeira').ItemDaLixeira} Item */

const NO_OP = () => {};
const IconeRestaurar = ICONE_DA_ACAO.restaurar.web;

/**
 * A lixeira (D-PROD-730, tela D-PROD-735): o que a pessoa pode excluir, foi excluído e ainda pode voltar.
 * O servidor decide quem vê e quem restaura; aqui só se mostra o que ele devolve.
 * @param {{ empresaId: string|null }} props
 */
export default function LixeiraTela({ empresaId }) {
  const queryClient = useQueryClient();
  const [situacao, setSituacao] = useState(NA_LIXEIRA);
  const [tipo, setTipo] = useState("");
  const [tipos, setTipos] = useState(/** @type {{ tipo: string, nome: string }[]} */ ([]));
  const [restaurandoId, setRestaurandoId] = useState(/** @type {string|null} */ (null));
  const ocupado = useRef(false);
  const colunas = colunasDaLixeira(situacao);

  const fetchPage = useCallback(
    async ({ limit, cursor, q }) => {
      const pagina = await listarLixeiraPagina({ empresaId, tipo, situacao, limit, cursor, q });
      setTipos((antes) => (antes.length === pagina.tipos.length ? antes : pagina.tipos));
      return pagina;
    },
    [empresaId, tipo, situacao],
  );

  const controller = useCadastroBase1Controller({
    storageKey: chaveDaLixeira(situacao),
    columnIds: colunas.map((c) => c.id),
    queryKey: ["lixeira", empresaId, situacao, tipo],
    fetchPage,
    duplicateLabelField: "nome",
    searchPlaceholder: t("settings.lixeiraBuscar", "Buscar na lixeira…"),
    exportFileName: "lixeira.csv",
    exportColumns: colunas.filter((c) => c.id !== "voltar"),
    getExportFieldValue: valorDaLixeira,
    getRecordTitle: (item) => String(item?.nome ?? t("navigation.lixeira", "Lixeira")),
    getRecordCode: () => undefined,
    getSearchHaystack: (item) => String(item.nome ?? ""),
    mapSearchSuggestion: (item) => ({ id: String(item.id), label: String(item.nome ?? ""), secondary: nomeDoTipo(item.tipo, item.tipo_nome) }),
    matchRowId: (item, id) => String(item.id) === String(id),
    getRowId: (item) => String(item.id),
    findRowById: (rows, id) => rows.find((r) => String(r.id) === String(id)),
    onSubmitRecord: NO_OP,
    onRequestDeleteMutation: NO_OP,
  });

  const marcados = /** @type {Item[]} */ (controller.visibleRows).filter((i) => i.pode_restaurar && controller.chrome.selectedIds.includes(String(i.id)));

  /** Um por vez, na ordem de quem saiu por último: é a ordem que devolve primeiro o que os outros usam. @param {Item[]} itens */
  const restaurar = async (itens) => {
    if (ocupado.current || itens.length === 0) return;
    ocupado.current = true;
    try {
      const refeitos = itens.filter((i) => i.como_volta === "lancado_de_novo");
      if (refeitos.length || itens.length > 1) {
        const ok = await confirmar({
          titulo: itens.length > 1 ? t("settings.lixeiraRestaurarVarios", "Restaurar {{n}} itens?", { n: itens.length }) : t("settings.lixeiraRestaurarPergunta", "Restaurar {{nome}}?", { nome: itens[0].nome }),
          descricao: refeitos.length
            ? t("settings.lixeiraLancadoDeNovo", "O que é de estoque, financeiro, atividade ou máquina volta como um lançamento novo, com número novo, e mexe no saldo de novo.")
            : t("settings.lixeiraVoltaIgual", "Eles voltam como estavam."),
          textoConfirmar: t("common.restaurar", "Restaurar"),
        });
        if (!ok) return;
      }
      let voltaram = 0;
      const avisos = /** @type {string[]} */ ([]);
      const erros = /** @type {string[]} */ ([]);
      for (const item of itens) {
        setRestaurandoId(item.id);
        try {
          const r = await restaurarDaLixeira(item.id);
          voltaram += 1;
          avisos.push(...(r?.avisos ?? []));
        } catch (erro) {
          const motivo = getApiErrorMessage(erro, t("settings.lixeiraNaoDeuParaRestaurar", "Não foi possível restaurar agora. Tente novamente."));
          erros.push(itens.length > 1 ? `${item.nome}: ${motivo}` : motivo);
        }
      }
      if (voltaram) {
        if (controller.showForm) controller.closeForm();
        controller.chrome.setSelectedIds([]);
        // O que volta pode ser de qualquer módulo: tudo o que está em memória é lido de novo.
        void queryClient.invalidateQueries();
        notifySuccess(
          t("settings.lixeiraRestaurado", "Restaurado"),
          itens.length === 1 ? t("settings.lixeiraVoltou", "{{nome}} voltou.", { nome: itens[0].nome }) : t("settings.lixeiraVoltaram", { one: "{{count}} item voltou.", other: "{{count}} itens voltaram." }, { count: voltaram }),
        );
      }
      if (avisos.length) notifyWarning(t("common.atencao", "Atenção"), [...new Set(avisos)].join(" "));
      if (erros.length) {
        notifyError(t("common.atencao", "Atenção"), erros.join(" "));
        if (!voltaram) void controller.recarregarLista();
      }
    } finally {
      ocupado.current = false;
      setRestaurandoId(null);
    }
  };
  const restaurarUm = (/** @type {Item} */ item) => void restaurar([item]);

  const filtrosDaTela = useMemo(
    () => [
      {
        id: "tipo",
        rotulo: t("settings.lixeiraTipo", "Tipo"),
        nome: t("settings.lixeiraFiltrarPorTipo", "Filtrar por tipo"),
        opcoes: [
          { value: "", label: t("settings.lixeiraTodosOsTipos", "Todos os tipos") },
          ...tipos.map((x) => ({ value: x.tipo, label: nomeDoTipo(x.tipo, x.nome) })).sort((a, b) => a.label.localeCompare(b.label)),
        ],
        valor: tipo,
        padrao: "",
        onChange: setTipo,
        coluna: "tipo",
        ocultarPadrao: true,
      },
      {
        id: "situacao",
        rotulo: t("common.situacao", "Situação"),
        nome: t("settings.lixeiraFiltrarPorSituacao", "Filtrar por situação"),
        opcoes: [
          { value: NA_LIXEIRA, label: t("settings.lixeiraNaLixeira", "Na lixeira") },
          { value: RESTAURADOS, label: t("settings.lixeiraRestaurados", "Restaurados") },
        ],
        valor: situacao,
        padrao: NA_LIXEIRA,
        onChange: (/** @type {string} */ v) => {
          controller.chrome.setSelectedIds([]);
          setSituacao(v);
        },
        ocultarPadrao: true,
        depois: true,
      },
    ],
    [tipos, tipo, situacao],
  );

  const contagemNomes =
    situacao === RESTAURADOS
      ? { um: t("settings.lixeiraItemRestaurado", "item restaurado"), varios: t("settings.lixeiraItensRestaurados", "itens restaurados") }
      : { um: t("settings.lixeiraItemNaLixeira", "item na lixeira"), varios: t("settings.lixeiraItensNaLixeira", "itens na lixeira") };
  const rotuloDosMarcados = t("settings.lixeiraRestaurarN", "Restaurar ({{n}})", { n: marcados.length });

  return (
    // Os botões seguem a resposta do servidor; a heurística de texto do Layout não se aplica.
    <AreaPermissaoExplicita>
      <FiltrosDaTelaContext.Provider value={filtrosDaTela}>
        <CadastroBase1Screen
          permissaoExplicita
          workspaceTitle={t("navigation.lixeira", "Lixeira")}
          searchPlaceholder={t("settings.lixeiraBuscar", "Buscar na lixeira…")}
          columnsForCardsToolbar={colunas}
          controller={{ ...controller, saving: false, chromeFooter: { ...controller.chromeFooter, contagemNomes } }}
          listErrorMessage={getApiErrorMessage(controller.listaQueryError, t("settings.lixeiraNaoCarregou", "Não foi possível carregar a lixeira. Verifique sua conexão e tente novamente."))}
          showCreate={false}
          showEdit={false}
          showDuplicate={false}
          showDelete={false}
          extraToolbar={
            marcados.length ? (
              <PillBtn type="button" tone="green" className="mg-act-novo mg-act-novo--texto" onClick={() => void restaurar(marcados)} data-testid="lixeira-restaurar-marcados">
                <IconeRestaurar className="h-4 w-4" aria-hidden />
                <span>{rotuloDosMarcados}</span>
              </PillBtn>
            ) : (
              <span className="mk-lixeira__explica" data-testid="lixeira-explica">{textoDaLixeira()}</span>
            )
          }
          extraToolbarNoFlutuante={
            marcados.length ? [{ key: "restaurar", label: rotuloDosMarcados, icon: <IconeRestaurar />, onSelect: () => void restaurar(marcados) }] : []
          }
          deleteDialog={{ title: "", descriptionOne: "", descriptionMany: () => "" }}
          recordForm={<FichaLixeira item={controller.editingItem} situacao={situacao} ocupado={restaurandoId === /** @type {any} */ (controller.editingItem)?.id} onRestaurar={restaurarUm} />}
          listSlot={
            <TabelaLixeira
              rows={controller.visibleRows}
              situacao={situacao}
              restaurandoId={restaurandoId}
              onRestaurar={restaurarUm}
              onPorque={(/** @type {Item} */ item) => avisar(t("settings.lixeiraNaoVolta", "Não volta"), porqueNaoVolta(item))}
              onOpen={controller.handleEdit}
              isLoading={controller.isLoading}
              showConfigColunas={controller.showConfigColunas}
              setShowConfigColunas={controller.setShowConfigColunas}
              matchesSearch={controller.matchesSearch}
              resetFiltersKey={controller.chrome.resetFiltersKey}
              onSelectionChange={controller.chrome.onSelectionChange}
              onFiltersActiveChange={controller.chrome.setFiltersActive}
              viewMode={controller.chrome.viewMode === "cards" ? "cards" : "table"}
              cardFields={controller.cardsPrefs.cardFields}
              cardsPerRow={controller.cardsPrefs.cardsPerRow}
              configureColumnsAnchorRef={controller.configureColumnsAnchorRef}
            />
          }
        />
      </FiltrosDaTelaContext.Provider>
    </AreaPermissaoExplicita>
  );
}
