import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { PillBtn } from "@/components/cadastro/base1/Base1Ui";
import { EsperandoDoModulo } from "./EfeitosDoRegistro";
import JanelaDoMotivo from "./JanelaDoMotivo";
import RegistroDoModulo, { AvisoDeTeste } from "./RegistroDoModulo";
import TabelaDoModulo, { colunasDaTabela, textoDaCelula } from "./TabelaDoModulo";
import { useCelular } from "@/components/common/MobileSheet";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { useFilaDeEnvio } from "@/hooks/useFilaDeEnvio";
import { CHAVE_DAS_AUTOMACOES } from "@/domain/makStudio/chaves";
import { efeitosLigados } from "@/domain/makStudio/textosDoStudio";
import { avisoSemInternet, nomeDesteRegistro, envioParado, nomesDoRegistro, semAUnidade, soNesteAparelho, valorNoRegistro } from "@/domain/makStudio/usoNaTela";
import { CHAVE_DO_USO, usoDoStudio } from "@/services/usoDoStudioService";
import { ICONE_DA_ACAO, ICONE_DO_STATUS, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { avisar } from "@/lib/maikeConfirmar";
import { notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { decimal } from "../../../compartilhado/plataforma/index.js";
import { campoDe } from "../../../compartilhado/makStudio/definicao.js";
import { acoesPossiveis, listaDoModulo } from "../../../compartilhado/makStudio/tela.js";

/** @typedef {import("@/services/usoDoStudioService").Disponivel} Disponivel @typedef {import("@/services/usoDoStudioService").Quem} Quem */
const SemInternet = ICONE_DO_STATUS.semInternet.web;
const Confirmar = ICONE_DA_ACAO.salvar.web;
const Aprovar = ICONE_DA_ACAO.aprovar.web;
const Recusar = ICONE_DA_ACAO.fechar.web;
const FORMULARIO = "uso-do-modulo";
/** A lista traz até aqui; mais do que isso, quem procura é a busca. */
const MAXIMO = 2000;
const POR_VEZ = 200;
/** Ação → o que ela pede para funcionar sem internet; as outras só valem com internet. @type {Record<string, string>} */
const SEM_INTERNET = { criar: "criar", alterar: "editar", excluir: "excluir", confirmar: "confirmar" };

/** Está com internet agora? */
function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const ler = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", ler);
    window.addEventListener("offline", ler);
    return () => { window.removeEventListener("online", ler); window.removeEventListener("offline", ler); };
  }, []);
  return online;
}
/** O que a conta do servidor recusa vem numa frase. @param {string} frase */
const comoFrase = (frase) => { const f = frase.charAt(0).toLocaleUpperCase() + frase.slice(1); return /[.!?]$/.test(f) ? f : `${f}.`; };
/** @param {any} erro */
const naoAbriu = (erro) => (erro instanceof RecusaDaLista ? erro.message : t("studio.naoDeuParaListar", "Não foi possível carregar a lista. Confira a internet e tente de novo."));
class RecusaDaLista extends Error {}

/**
 * Usar um módulo criado no MAK Studio: a lista do que foi lançado e o registro aberto, com e sem internet.
 * @param {{ modulo: Disponivel, quem: Quem, lancar?: boolean, aoAbrirLancamento?: () => void, acaoDoTeste?: React.ReactNode }} props `lancar`: já abre um
 *   lançamento novo; `acaoDoTeste`: o botão ao lado do aviso de teste
 */
export default function UsoDoModulo({ modulo, quem, lancar = false, aoAbrirLancamento = () => {}, acaoDoTeste = null }) {
  const def = modulo.documento;
  const cliente = useQueryClient();
  const online = useOnline();
  const celular = useCelular();
  const politica = useMemo(() => /** @type {Record<string, any>} */ (usoDoStudio.politica(modulo, quem)), [modulo, quem]);
  const nomes = useMemo(() => nomesDoRegistro(def), [def]);
  const lista = useMemo(() => listaDoModulo(def, modulo.grupos ?? null), [def, modulo]);
  const colunas = useMemo(() => colunasDaTabela(lista), [lista]);
  const chave = useMemo(() => [CHAVE_DO_USO, "registros", modulo.id, quem.empresa_id, quem.ambiente], [modulo.id, quem.empresa_id, quem.ambiente]);
  const [salvando, setSalvando] = useState(false);
  const [pedindoMotivo, setPedindoMotivo] = useState(/** @type {{ acao: "recusar"|"cancelar", registro: any }|null} */ (null));
  const [mostradas, setMostradas] = useState(/** @type {any[]} */ ([]));
  const aoMostrar = useCallback((/** @type {{ rows: any[] }} */ { rows }) => setMostradas(rows), []);

  // Deixa no aparelho o que o módulo usa sem internet.
  useEffect(() => { if (online && politica.consultar) void Promise.resolve(usoDoStudio.preparar?.({ empresa_id: quem.empresa_id, ambiente: quem.ambiente })).catch(() => {}); }, [online, politica, quem.empresa_id, quem.ambiente]);
  const comEfeito = quem.ambiente === "real" && efeitosLigados(def).length > 0;
  // Confirmar ou cancelar também muda o que ficou pronto em outro módulo.
  const recarregar = useCallback(() => Promise.all([chave, ...(comEfeito ? [[CHAVE_DAS_AUTOMACOES]] : [])].map((queryKey) => cliente.invalidateQueries({ queryKey }))), [cliente, chave, comEfeito]);
  // Um envio que subiu, voltou ou parou muda a lista.
  const fila = useFilaDeEnvio();
  const antes = useRef({ itens: fila.itens, online });
  useEffect(() => {
    if (antes.current.itens === fila.itens && antes.current.online === online) return;
    antes.current = { itens: fila.itens, online };
    void recarregar();
  }, [fila.itens, online, recarregar]);

  const fetchPage = useCallback(async (/** @type {{ limit: number, q?: string }} */ { limit, q }) => {
    const comInternet = navigator.onLine !== false;
    const trazer = async (/** @type {"servidor"|undefined} */ em, parar = false) => {
      const linhas = /** @type {Map<string, any>} */ (new Map());
      let cursor = null, completo = true, guardada = true, onde = "", total = 0;
      do {
        const r = /** @type {any} */ (await usoDoStudio.lista(modulo, quem, { busca: q ?? "", limite: POR_VEZ, cursor, ...(em ? { em } : {}) }));
        if (!r.ok) throw new RecusaDaLista(comoFrase(r.mensagem));
        const antes = linhas.size;
        for (const x of r.registros) if (!linhas.has(x.id)) linhas.set(x.id, x);
        if (!cursor) total = r.quantidade ?? 0;
        // Uma página que não traz nada novo encerra: a lista nunca fica carregando para sempre.
        cursor = linhas.size > antes ? r.proximo : null;
        completo &&= r.completo;
        guardada = r.guardada;
        onde = r.em;
      } while (cursor && linhas.size < MAXIMO && !(parar && !completo));
      return { linhas: [...linhas.values()], completo: completo && !cursor, cortada: Boolean(cursor), guardada, onde, total: Math.max(total, linhas.size) };
    };
    let r = await trazer(undefined, comInternet);
    let parcial = false;
    // O aparelho guarda só os mais novos: com internet, o servidor traz o resto. Se ele não responder, vale o que há aqui, e a tela diz.
    if (r.onde === "aparelho" && !r.completo && comInternet) {
      try { r = await trazer("servidor"); } catch (erro) {
        if (erro instanceof RecusaDaLista) throw erro;
        r = await trazer(undefined);
        parcial = true;
      }
    }
    // Sem a cópia e sem nada lançado aqui, "nenhum registro" seria mentira: não deu para ler.
    if (!r.guardada && !r.linhas.length) throw new Error("sem cópia da lista");
    return { items: r.linhas, next_cursor: null, has_more: false, total: r.total, limit, completo: r.completo, cortada: r.cortada, parcial };
  }, [modulo, quem]);

  const titulo = useCallback((/** @type {any} */ r) => (r?.id ? nomeDesteRegistro(def, r) : nomes.novo), [def, nomes]);
  const c = useCadastroBase1Controller({
    storageKey: `colunas_modulo_${modulo.id}`, columnIds: colunas.map((x) => x.id), queryKey: chave, fetchPage,
    duplicateLabelField: "titulo", searchPlaceholder: t("studio.buscarNoModulo", "Buscar {{nome}}…", { nome: nomes.varios }), exportFileName: `${lista.nome}.csv`, exportColumns: colunas,
    getExportFieldValue: (r, id) => textoDaCelula(def, r, id), getRecordTitle: titulo, getRecordCode: () => undefined,
    getSearchHaystack: (/** @type {any} */ r) => `${r.titulo ?? ""} ${colunas.map((x) => textoDaCelula(def, r, x.id)).join(" ")}`,
    mapSearchSuggestion: (/** @type {any} */ r) => ({ id: r.id, label: String(r.titulo || nomeDesteRegistro(def, r)) }),
    matchRowId: (r, id) => r.id === id, getRowId: (r) => r.id, findRowById: (linhas, id) => linhas.find((r) => r.id === id),
    onSubmitRecord: () => {}, onRequestDeleteMutation: (ids) => void excluir(ids), saving: salvando,
  });
  const linhas = /** @type {any[]} */ (c.visibleRows);
  // O registro aberto acompanha a lista: sobe, ganha número ou muda de situação sem fechar.
  const aberto = /** @type {any} */ (c.editingItem);
  const registro = c.showForm && aberto?.id ? (c.isEditing ? aberto : linhas.find((r) => r.id === aberto.id) ?? aberto) : null;
  const marcados = c.showForm ? (registro ? [registro] : []) : linhas.filter((r) => c.chrome.selectedIds.includes(r.id));
  const um = marcados.length === 1 ? marcados[0] : null;

  const daAqui = useCallback((/** @type {string} */ acao) => online || (SEM_INTERNET[acao] ? politica[SEM_INTERNET[acao]] === true : false), [online, politica]);
  // O que o servidor recusou antes de existir lá só se corrige ou se exclui.
  const pode = (/** @type {any} */ r, /** @type {string} */ acao) => !(envioParado(r) && !r.versao && !["alterar", "excluir"].includes(acao)) && daAqui(acao) && acoesPossiveis(def, r, modulo.acoes).includes(acao);

  /** Envia e diz o que houve. @returns {Promise<any>} */
  const fazer = async (/** @type {any} */ pedido, /** @type {string} */ feito, /** @type {string} */ naoFeito) => {
    setSalvando(true);
    try {
      const r = /** @type {any} */ (await usoDoStudio.salvar(modulo, quem, pedido));
      if (!r.ok) { await avisar(naoFeito, comoFrase(r.mensagem)); return null; }
      // A ação seguinte sobre o mesmo registro parte da versão nova; um lançamento novo não precisa esperar a lista.
      if (pedido.registro) await recarregar(); else void recarregar();
      if (r.estado === "aguardando") notifySuccess(nomes.feminino ? t("studio.guardadaNoAparelho", "Guardada no aparelho") : t("studio.guardadoNoAparelho", "Guardado no aparelho"), t("studio.sobeSozinho", "Sobe quando o sinal voltar."));
      else notifySuccess(feito);
      for (const a of r.avisos ?? []) notifyWarning(t("common.atencao", "Atenção"), comoFrase(a.mensagem ?? String(a)));
      return r;
    } catch {
      await avisar(naoFeito, t("studio.tenteDeNovo", "Confira a internet e tente de novo."));
      return null;
    } finally { setSalvando(false); }
  };
  const salvar = async (/** @type {{ entrada: any, copias: any, arquivos: any[] }} */ o) => {
    const r = await fazer({ acao: registro ? "alterar" : "criar", registro, ...o }, nomes.feminino ? t("studio.salva", "Salva") : t("studio.salvo", "Salvo"), t("studio.naoSalvou", "Não foi salvo"));
    if (!r) return;
    if (registro) { if (r.registro) c.setEditingItem(r.registro); c.setIsEditing(false); } else c.closeForm();
  };
  const agir = async (/** @type {"confirmar"|"aprovar"|"recusar"|"cancelar"} */ acao, /** @type {any} */ r, /** @type {string} */ motivo = "") => {
    const nome = nomeDesteRegistro(def, r);
    const feito = { confirmar: t("studio.feitoConfirmar", "{{nome}}: confirmação feita", { nome }), aprovar: t("studio.feitoAprovar", "{{nome}}: aprovação feita", { nome }), recusar: t("studio.feitoRecusar", "{{nome}}: recusa feita", { nome }), cancelar: t("studio.feitoCancelar", "{{nome}}: cancelamento feito", { nome }) }[acao];
    const pronto = await fazer({ acao, registro: r, ...(motivo ? { motivo } : {}) }, feito, t("studio.naoDeuCerto", "Não deu certo"));
    if (pronto) setPedindoMotivo(null);
  };
  const excluir = async (/** @type {string[]} */ ids) => {
    for (const id of ids) {
      const r = linhas.find((x) => x.id === id) ?? (registro?.id === id ? registro : null);
      if (r && !(await fazer({ acao: "excluir", registro: r }, t("studio.excluiu", "Excluído"), t("studio.naoExcluiu", "Não foi excluído")))) return;
    }
    if (c.showForm) c.closeForm();
  };

  const acoes = um ? [
    pode(um, "confirmar") ? { key: "confirmar", label: t("common.confirmar", "Confirmar"), Icone: Confirmar, simbolo: sfDaAcao("salvar"), onSelect: () => void agir("confirmar", um) } : null,
    pode(um, "aprovar") ? { key: "aprovar", label: t("studio.aprovar", "Aprovar"), Icone: Aprovar, simbolo: sfDaAcao("aprovar"), onSelect: () => void agir("aprovar", um) } : null,
    pode(um, "recusar") ? { key: "recusar", label: t("studio.recusar", "Recusar"), Icone: Recusar, simbolo: sfDaAcao("fechar"), onSelect: () => setPedindoMotivo({ acao: "recusar", registro: um }) } : null,
  ].flatMap((x) => (x ? [x] : [])) : [];
  const podeCriar = pode(null, "criar");
  const { openNew } = c;
  const lancou = useRef(false);
  useEffect(() => {
    if (!lancar) { lancou.current = false; return; }
    if (lancou.current) return;
    lancou.current = true;
    if (podeCriar) openNew();
    aoAbrirLancamento();
  }, [lancar, podeCriar, openNew, aoAbrirLancamento]);
  const guardados = linhas.filter(soNesteAparelho).length;
  const pagina = /** @type {any} */ (cliente.getQueryData([...chave, c.chrome.appliedSearch, c.chromeFooter.pageSize]))?.pages?.[0];
  const completo = pagina?.completo !== false;
  // Soma o que está à vista; o que foi cancelado não conta.
  const totais = completo ? lista.totais.map((/** @type {string} */ id) => {
    const valores = mostradas.filter((r) => r.situacao !== "cancelado").map((r) => r.valores?.[id]).filter((v) => v !== null && v !== undefined && v !== "");
    const campo = campoDe(def, id);
    const soma = decimal.escreverDecimal(valores.reduce((x, v) => decimal.somar(x, decimal.lerDecimal(String(v))), decimal.lerDecimal("0")));
    return { id, rotulo: semAUnidade(campo?.rotulo), texto: valorNoRegistro(campo, soma, { comUnidade: true }) };
  }) : [];

  // Editar parte sempre do registro de agora, e não do que estava aberto antes de confirmar, recusar ou salvar.
  const editar = () => { if (registro && !c.isEditing) c.setEditingItem(registro); return c.handleEditSelected(); };

  const recado = pagina?.parcial && online ? t("studio.listaParcial", "Não deu para falar com o servidor. Aqui está só o que ficou guardado neste aparelho.")
    : pagina?.cortada ? t("studio.listaCortada", "Aqui estão os {{quantidade}} registros mais novos. Para achar os outros, use a busca.", { quantidade: numeroNaTela(linhas.length) }) : null;
  const esperando = comEfeito && online && !c.showForm;
  const aviso = online && !recado && !esperando && quem.ambiente !== "teste" ? null : (
    <>
      {quem.ambiente === "teste" ? <AvisoDeTeste acao={acaoDoTeste} /> : null}
      {online ? null : <p className="mk-uso__faixa" role="status" data-testid="uso-sem-internet"><SemInternet className="h-4 w-4" aria-hidden /> <span>{avisoSemInternet(def, guardados, politica.criar === true && podeCriar)}</span></p>}
      {recado ? <p className="mk-uso__faixa" role="status" data-testid="uso-recado"><span>{recado}</span></p> : null}
      {esperando ? <EsperandoDoModulo moduloId={modulo.id} empresaId={quem.empresa_id} /> : null}
    </>
  );
  return (
    <div className="mk-uso" data-permissao-explicita="" data-testid="uso-do-modulo">
      <CadastroBase1Screen
        workspaceTitle={quem.ambiente === "teste" ? t("studio.emTesteTitulo", "{{nome}} (em teste)", { nome: lista.nome }) : lista.nome}
        searchPlaceholder={t("studio.buscarNoModulo", "Buscar {{nome}}…", { nome: nomes.varios })}
        createLabel={nomes.novo}
        createText={nomes.novo}
        attachDisabledReason=""
        formId={FORMULARIO}
        columnsForCardsToolbar={colunas}
        controller={{ ...c, handleEditSelected: editar, chromeFooter: { ...c.chromeFooter, onPageSizeChange: undefined, onLoadMore: undefined } }}
        listErrorMessage={naoAbriu(c.listaQueryError)}
        contagemNomes={nomes}
        recordMigalha
        recordSubtitulo={online ? undefined : { texto: t("common.semInternet", "Sem internet"), semInternet: true }}
        resumoExtra={totais.length ? totais.map((x) => <span key={x.id}>{x.rotulo} <b>{x.texto}</b></span>) : null}
        listBanner={celular ? null : aviso}
        recordForm={c.showForm ? <RegistroDoModulo key={`${c.formEpoch}:${registro?.id ?? "novo"}:${c.isEditing ? "e" : "v"}`} modulo={modulo} quem={quem} registro={registro} editando={c.isEditing} formId={FORMULARIO} aoSalvar={salvar} /> : null}
        permissaoExplicita
        showCreate={podeCriar}
        showEdit={!um || pode(um, "alterar")}
        showDelete={marcados.length > 0 && marcados.every((r) => pode(r, "excluir"))}
        showDuplicate={false}
        extraToolbar={acoes.length ? acoes.map(({ key, label, Icone, onSelect }) => (
          <PillBtn key={key} tone="gray" className="mg-act-ic mg-toolbar__action--wide" onClick={onSelect} disabled={salvando} aria-label={label} title={label} data-testid={`uso-${key}`}><Icone className="h-4 w-4" aria-hidden /></PillBtn>
        )) : null}
        extraToolbarNoFlutuante={acoes.map(({ key, label, Icone, onSelect }) => ({ key, label, icon: <Icone />, onSelect }))}
        additionalMoreActions={um && pode(um, "cancelar") ? [{ key: "cancelar-registro", label: t("studio.cancelarEste", "Cancelar {{nome}}", { nome: nomeDesteRegistro(def, um) }), simbolo: sfDaAcao("fechar"), icon: <Recusar className="h-4 w-4" />, onSelect: () => setPedindoMotivo({ acao: "cancelar", registro: um }) }] : []}
        deleteDialog={{
          title: t("studio.excluirPergunta", "Excluir?"), descriptionOne: um ? t("studio.excluirUm", "{{nome}} sai da lista.", { nome: nomeDesteRegistro(def, um) }) : "",
          descriptionMany: (n) => t("studio.excluirVarios", { one: "{{count}} registro sai da lista.", other: "{{count}} registros saem da lista." }, { count: n }),
        }}
        listSlot={(
          <>
          {/* No celular o aviso fica entre os filtros e a lista; com um registro aberto, quem diz é o topo. */}
          {celular ? aviso : null}
          <TabelaDoModulo
            definicao={def}
            lista={lista}
            colunas={colunas}
            linhas={linhas}
            storageKey={`colunas_modulo_${modulo.id}`}
            onOpen={c.handleEdit}
            onDisplayChange={aoMostrar}
            isLoading={c.isLoading}
            showConfigColunas={c.showConfigColunas}
            setShowConfigColunas={c.setShowConfigColunas}
            searchQuery=""
            matchesSearch={c.matchesSearch}
            resetFiltersKey={c.chrome.resetFiltersKey}
            onSelectionChange={c.chrome.onSelectionChange}
            onFiltersActiveChange={c.chrome.setFiltersActive}
            viewMode={c.chrome.viewMode === "cards" ? "cards" : "table"}
            cardFields={c.cardsPrefs.cardFields}
            cardsPerRow={c.cardsPrefs.cardsPerRow}
            configureColumnsAnchorRef={c.configureColumnsAnchorRef}
          />
          </>
        )}
      />
      {pedindoMotivo ? (
        <JanelaDoMotivo
          titulo={pedindoMotivo.acao === "recusar" ? t("studio.recusarPergunta", "Recusar {{nome}}?", { nome: nomeDesteRegistro(def, pedindoMotivo.registro) }) : t("studio.cancelarPergunta", "Cancelar {{nome}}?", { nome: nomeDesteRegistro(def, pedindoMotivo.registro) })}
          confirmar={pedindoMotivo.acao === "recusar" ? t("studio.recusar", "Recusar") : t("studio.cancelarRegistro", "Cancelar registro")}
          salvando={salvando}
          aoConfirmar={(motivo) => void agir(pedindoMotivo.acao, pedindoMotivo.registro, motivo)}
          aoFechar={() => setPedindoMotivo(null)}
        />
      ) : null}
    </div>
  );
}
