import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { PillBtn } from "@/components/cadastro/base1/Base1Ui";
import CalendarioDoModulo from "./CalendarioDoModulo";
import { EsperandoDoModulo } from "./EfeitosDoRegistro";
import { EsperandoEnvio } from "./FaixaDeEnvio";
import ImpressaoDoRegistro from "./ImpressaoDoRegistro";
import JanelaDePassar from "./JanelaDePassar";
import JanelaDoMotivo from "./JanelaDoMotivo";
import QuadroDoModulo from "./QuadroDoModulo";
import RegistroDoModulo, { AvisoDeTeste } from "./RegistroDoModulo";
import TabelaDoModulo, { chaveDaOrdem, colunasDaTabela, semRegistros, textoDaCelula } from "./TabelaDoModulo";
import { BarraDasVisoesGuardadas, JanelaDaVisao, useVisoesGuardadas } from "./VisoesGuardadas";
import { BarraDeVisoes, FotoDoRegistro } from "./VisoesDoModulo";
import { useCelular } from "@/components/common/MobileSheet";
import { useIdaEVolta } from "./useIdaEVolta";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { useFilaDeEnvio } from "@/hooks/useFilaDeEnvio";
import { CHAVE_DAS_AUTOMACOES, CHAVE_DOS_RELATORIOS } from "@/domain/makStudio/chaves";
import { quandoSobe } from "@/domain/makStudio/aplicativoNaTela";
import { chaveDasColunas } from "@/domain/makStudio/lista";
import { efeitosLigados } from "@/domain/makStudio/textosDoStudio";
import { comoFrase, fraseDaFalha, fraseDaRecusa } from "@/domain/makStudio/frasesDoUso";
import { avisoSemInternet, nomeDesteRegistro, envioParado, nomesDoRegistro, soNesteAparelho } from "@/domain/makStudio/usoNaTela";
import { avisoDosQueFaltam, filtrosNaTela, visaoParaGuardar } from "@/domain/makStudio/visaoGuardada";
import { SEM_VALOR, apareceNoRegistro, colunaDoRegistro, guardarVisao, lerVisao, quantosRegistros, somaDoCampo } from "@/domain/makStudio/visoes";
import { CHAVE_DO_USO, usoDoStudio } from "@/services/usoDoStudioService";
import { ICONE_DA_ACAO, ICONE_DO_STATUS, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { exportCadastroCsv } from "@/components/cadastro/base1/cadastroExportCsv";
import { loadCadastroBase1ColumnPrefs } from "@/lib/cadastroBase1ColumnPrefs";
import { avisar } from "@/lib/maikeConfirmar";
import { notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { podeEditarCampo } from "../../../compartilhado/makStudio/acesso.js";
import { palavrasDaBusca } from "../../../compartilhado/makStudio/consulta.js";
import { campoDe, etapasDe } from "../../../compartilhado/makStudio/definicao.js";
import { passagensPossiveis } from "../../../compartilhado/makStudio/etapas.js";
import { buscaDoRegistro } from "../../../compartilhado/makStudio/registro.js";
import { campoAutomatico } from "../../../compartilhado/makStudio/tipos.js";
import { acoesPossiveis, entradaInicial, listaDoModulo, visoesDoModulo } from "../../../compartilhado/makStudio/tela.js";

const PainelDaFonte = lazy(() => import("@/components/makRelatorios/PainelDaFonte"));
/** @typedef {import("@/services/usoDoStudioService").Disponivel} Disponivel @typedef {import("@/services/usoDoStudioService").Quem} Quem */
const SemInternet = ICONE_DO_STATUS.semInternet.web;
const Confirmar = ICONE_DA_ACAO.salvar.web;
const Aprovar = ICONE_DA_ACAO.aprovar.web;
const Recusar = ICONE_DA_ACAO.fechar.web;
const Passar = ICONE_DA_ACAO.trocarImplemento.web;
const Filtrar = ICONE_DA_ACAO.filtrar.web;
const FORMULARIO = "uso-do-modulo";
/** A lista traz até aqui; mais do que isso, quem procura é a busca. */
const MAXIMO = 2000;
const POR_VEZ = 200;
/** A ordem do módulo quem faz é a tabela; aqui, a mais nova primeiro, para o corte dos 2.000 tirar os antigos. */
const MAIS_NOVOS = { campo: "numero", direcao: "desc" };
/** Ação → o que ela pede para funcionar sem internet; as outras só valem com internet. @type {Record<string, string>} */
const SEM_INTERNET = { criar: "criar", alterar: "editar", excluir: "excluir", confirmar: "confirmar", passar: "editar" };

/** Está com internet agora? */
export function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const ler = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", ler);
    window.addEventListener("offline", ler);
    return () => { window.removeEventListener("online", ler); window.removeEventListener("offline", ler); };
  }, []);
  return online;
}
/** @param {any} erro */
const naoAbriu = (erro) => (erro instanceof RecusaDaLista ? erro.message : t("studio.naoDeuParaListar", "Não foi possível carregar a lista. Confira a internet e tente de novo."));
class RecusaDaLista extends Error {}

/**
 * Usar um módulo criado no MAK Studio: a lista do que foi lançado e o registro aberto, com e sem internet.
 * @param {{ modulo: Disponivel, quem: Quem, lancar?: boolean, aoAbrirLancamento?: () => void, acaoDoTeste?: React.ReactNode, aoImportar?: () => void }} props `lancar`: já abre um
 *   lançamento novo; `acaoDoTeste`: o botão ao lado do aviso de teste; `aoImportar`: leva à planilha deste módulo, para quem a abre
 */
export default function UsoDoModulo({ modulo, quem, lancar = false, aoAbrirLancamento = () => {}, acaoDoTeste = null, aoImportar }) {
  const def = modulo.documento;
  const cliente = useQueryClient();
  const online = useOnline();
  const celular = useCelular();
  const politica = useMemo(() => /** @type {Record<string, any>} */ (usoDoStudio.politica(modulo, quem)), [modulo, quem]);
  const nomes = useMemo(() => nomesDoRegistro(def), [def]);
  const lista = useMemo(() => listaDoModulo(def, modulo.grupos ?? null), [def, modulo]);
  const colunas = useMemo(() => colunasDaTabela(lista), [lista]);
  const visiveis = useMemo(() => colunas.filter((x) => x.default !== false), [colunas]);
  const preferencias = chaveDasColunas(modulo.id, lista);
  const chave = useMemo(() => [CHAVE_DO_USO, "registros", modulo.id, quem.empresa_id, quem.ambiente], [modulo.id, quem.empresa_id, quem.ambiente]);
  const [salvando, setSalvando] = useState(false);
  const [pedindoMotivo, setPedindoMotivo] = useState(/** @type {{ acao: "recusar"|"cancelar", registros: any[] }|null} */ (null));
  const [passando, setPassando] = useState(/** @type {any[]|null} */ (null));
  // Lista (tabela, cartões ou linhas), quadro ou calendário: como a pessoa deixou neste aparelho ou, sem isso, como o módulo abre.
  const visoes = useMemo(() => visoesDoModulo(def, modulo.grupos ?? null), [def, modulo]);
  const [visao, setVisao] = useState(() => lerVisao(modulo.id));
  const [pedida] = useState(visao.visao ?? lista.modo);
  const forma = visao.visao ?? lista.modo;
  // Os números e gráficos vêm do servidor, só do que é de verdade.
  const temPainel = online && quem.ambiente === "real";
  const especial = forma === "painel" && temPainel ? "painel" : forma === "quadro" && visoes.quadro.length ? "quadro" : forma === "calendario" && visoes.calendario.length ? "calendario" : null;
  const campoDaVisao = (/** @type {"quadro"|"calendario"} */ qual) => { const aceitos = visoes[qual]; return String(([visao[`${qual}_por`], lista[`${qual}_por`]].map((id) => aceitos.find((c) => c.id === id)).find(Boolean) ?? aceitos[0])?.id); };
  const verComo = (/** @type {import("@/domain/makStudio/visoes").VisaoGuardada} */ nova) => { const v = { ...visao, ...nova }; setVisao(v); guardarVisao(modulo.id, v); };
  const ida = useIdaEVolta();
  /** O registro aberto por uma ligação de outro, e o nome de onde se veio; `novo` = o lançamento que ela abriu. */
  const [vindo, setVindo] = useState(/** @type {{ id: string, nome: string }|null} */ (null));
  const [vendoProntos, setVendoProntos] = useState(false);
  const [imprimindo, setImprimindo] = useState(/** @type {any} */ (null));
  const fimDaImpressao = useCallback(() => setImprimindo(null), []);
  const [mostradas, setMostradas] = useState(/** @type {any[]|null} */ (null));
  // A grade avisa a cada vez que filtra; trocar o estado pelas mesmas linhas a faria filtrar de novo, sem fim.
  const aoMostrar = useCallback((/** @type {{ rows: any[] }} */ { rows }) => setMostradas((antes) => (antes?.length === rows.length && antes.every((r, i) => r === rows[i]) ? antes : rows)), []);

  // Deixa no aparelho o que o módulo usa sem internet.
  useEffect(() => { if (online && politica.consultar) void Promise.resolve(usoDoStudio.preparar?.({ empresa_id: quem.empresa_id, ambiente: quem.ambiente })).catch(() => {}); }, [online, politica, quem.empresa_id, quem.ambiente]);
  const comEfeito = quem.ambiente === "real" && efeitosLigados(def).length > 0;
  // Confirmar ou cancelar também muda o que ficou pronto em outro módulo; e o painel conta o que acabou de ser lançado.
  const recarregar = useCallback(() => Promise.all([chave, [CHAVE_DOS_RELATORIOS, "painel"], ...(comEfeito ? [[CHAVE_DAS_AUTOMACOES]] : [])].map((queryKey) => cliente.invalidateQueries({ queryKey }))), [cliente, chave, comEfeito]);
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
        const r = /** @type {any} */ (await usoDoStudio.lista(modulo, quem, { busca: q ?? "", ordem: MAIS_NOVOS, limite: POR_VEZ, cursor, ...(em ? { em } : {}) }));
        if (!r.ok) throw new RecusaDaLista(comoFrase(fraseDaRecusa(def, r)));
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
  }, [def, modulo, quem]);

  const titulo = useCallback((/** @type {any} */ r) => (r?.id ? nomeDesteRegistro(def, r) : nomes.novo), [def, nomes]);
  const c = useCadastroBase1Controller({
    storageKey: preferencias, columnIds: visiveis.map((x) => x.id), initialViewMode: pedida === "cartoes" ? "cards" : visao.visao === "tabela" ? "table" : undefined, queryKey: chave, fetchPage,
    duplicateLabelField: "titulo", searchPlaceholder: t("studio.buscarNoModulo", "Buscar {{nome}}…", { nome: nomes.varios }), exportFileName: `${lista.nome}.csv`, exportColumns: visiveis,
    getExportFieldValue: (r, id) => textoDaCelula(def, r, id), getRecordTitle: titulo, getRecordCode: () => undefined,
    getSearchHaystack: () => "", mapSearchSuggestion: (/** @type {any} */ r) => ({ id: r.id, label: "" }),
    matchRowId: (r, id) => r.id === id, getRowId: (r) => r.id, findRowById: (linhas, id) => linhas.find((r) => r.id === id),
    onSubmitRecord: () => {}, onRequestDeleteMutation: (ids) => void excluir(ids), saving: salvando,
  });
  const linhas = /** @type {any[]} */ (c.visibleRows);
  // D-PROD-817: a lista como está, para guardar com um nome; e a que se guardou, de volta nela.
  const estadoDaLista = useRef(/** @type {any} */ (null));
  const [daVisao, setDaVisao] = useState(/** @type {any} */ (null));
  const guardadas = useVisoesGuardadas({
    modulo, quem, online,
    naTela: () => visaoParaGuardar(def, colunas, {
      busca: c.chrome.appliedSearch, linhas: c.lista.items, estado: estadoDaLista.current,
      // As linhas do celular são a lista de lá, e não os cartões do computador.
      forma: especial && especial !== "painel" ? { modo: especial, campo: campoDaVisao(especial) } : { modo: !celular && c.chrome.viewMode === "cards" ? "cartoes" : "tabela" },
    }),
    aoAbrir: ({ busca = "", filtros, ordem, colunas: aVista, forma: comoVer }, fora) => {
      const { modo, campo } = comoVer ?? { modo: lista.modo, campo: undefined };
      const cartoes = celular || modo === "cartoes";
      c.handleSearchApply(busca);
      setDaVisao({ chave: Date.now(), filtros: filtrosNaTela(def, colunas, filtros), ordem: ordem ? { key: ordem.campo, direction: ordem.direcao } : { key: chaveDaOrdem(def, lista), direction: lista.ordem.direcao }, colunas: aVista ?? visiveis.map((x) => x.id) });
      if (modo === "quadro" || modo === "calendario") verComo({ visao: modo, ...(campo ? { [`${modo}_por`]: campo } : {}) });
      else { verComo({ visao: cartoes ? "cartoes" : "tabela" }); c.chrome.setViewMode(cartoes ? "cards" : "table"); }
      if (fora) notifyWarning(t("common.atencao", "Atenção"), avisoDosQueFaltam(fora));
    },
  });
  const foto = useMemo(() => (visoes.foto ? (/** @type {any} */ r, /** @type {boolean} */ pequena) => <FotoDoRegistro modulo={modulo} quem={quem} registro={r} campo={/** @type {any} */ (visoes.foto)} altura={pequena ? 44 : 132} largura={pequena ? 44 : undefined} /> : undefined), [visoes, modulo, quem]);
  // A sugestão procura no mesmo texto e do mesmo jeito que a busca: o que ela mostra, o Enter também acha.
  const digitado = c.chrome.searchInput;
  const daLista = /** @type {any[]} */ (c.lista.items);
  const sugestoes = useMemo(() => {
    const palavras = palavrasDaBusca(digitado);
    if (!palavras.length) return [];
    const achadas = [];
    for (const r of daLista) {
      const texto = buscaDoRegistro(def, r.valores, r.numero);
      if (palavras.every((p) => texto.includes(p)) && achadas.push({ id: r.id, label: String(r.titulo || nomeDesteRegistro(def, r)) }) === 8) break;
    }
    return achadas;
  }, [def, daLista, digitado]);
  // A lista continua buscando o que a pessoa digitou, e fica só o registro tocado: o nome dele pode ter o que a busca não alcança.
  const escolherSugestao = (/** @type {{ id: string }} */ { id }) => c.handleSearchSuggestionPick({ id, label: digitado });
  // O registro aberto acompanha a lista: sobe, ganha número ou muda de situação sem fechar.
  const aberto = /** @type {any} */ (c.editingItem);
  const registro = c.showForm && aberto?.id ? (c.isEditing ? aberto : linhas.find((r) => r.id === aberto.id) ?? aberto) : null;
  const volta = c.showForm && vindo && vindo.id === (registro?.id ?? "novo") ? vindo : null;
  const { handleEdit, openNew, setEditingItem } = c;
  // Veio de uma ligação: abre o registro pedido, esteja ele na lista ou não.
  const abrindo = useRef(/** @type {string|null} */ (null));
  const naTela = useRef(true);
  useEffect(() => { naTela.current = true; return () => { naTela.current = false; }; }, []);
  useEffect(() => {
    if (abrindo.current === ida.abrir) return;
    const id = abrindo.current = ida.abrir;
    if (!id) return;
    void usoDoStudio.registro(modulo, quem, id).catch(() => null).then((/** @type {any} */ r) => {
      if (!naTela.current || abrindo.current !== id) return;
      ida.abriu();
      if (!r) { void avisar(t("studio.registroNaoAbriu", "O registro não abriu"), navigator.onLine === false ? t("studio.registroForaDoAparelho", "Ele não está guardado neste aparelho. Abra de novo com internet.") : t("studio.registroNaoExiste", "Ele foi excluído ou não está liberado para você.")); return; }
      setVindo(ida.de ? { id, nome: ida.de.nome } : null);
      handleEdit(r);
    });
  }, [ida, modulo, quem, handleEdit]);
  const irPara = (/** @type {string} */ outro, /** @type {{ registro?: string, entrada?: Record<string, any> }} */ para) => { if (registro) ida.ir(outro, para, { id: registro.id, nome: String(registro.titulo || nomeDesteRegistro(def, registro)) }); };
  const marcados = c.showForm ? (registro ? [registro] : []) : linhas.filter((r) => c.chrome.selectedIds.includes(r.id));
  const um = marcados.length === 1 ? marcados[0] : null;

  const daAqui = useCallback((/** @type {string} */ acao) => online || (SEM_INTERNET[acao] ? politica[SEM_INTERNET[acao]] === true : false), [online, politica]);
  // O que o servidor recusou antes de existir lá só se corrige ou se exclui.
  const pode = (/** @type {any} */ r, /** @type {string} */ acao) => !(envioParado(r) && !r.versao && !["alterar", "excluir"].includes(acao)) && daAqui(acao) && acoesPossiveis(def, r, modulo.acoes).includes(acao);

  /** Para que etapas esta pessoa pode passar este registro agora. @param {any} r */
  const paraOnde = (r) => (pode(r, "passar") ? passagensPossiveis(def, r, { acoes: modulo.acoes, grupos: modulo.grupos ?? null }) : []);

  // O segundo toque chega antes de a tela desenhar o botão desligado.
  const ocupado = useRef(false);
  const emCurso = useRef(/** @type {Promise<unknown>} */ (Promise.resolve()));
  /** Uma ação por vez; a que chega no meio é o mesmo toque repetido. @template T @param {() => Promise<T>} acao @returns {Promise<T|null>} */
  const umaPorVez = async (acao) => {
    if (ocupado.current) return null;
    ocupado.current = true;
    setSalvando(true);
    const feita = acao();
    emCurso.current = feita.catch(() => null);
    try { return await feita; } finally { ocupado.current = false; setSalvando(false); }
  };
  /** Envia e diz o que houve. @returns {Promise<any>} */
  const fazer = (/** @type {any} */ pedido, /** @type {string} */ feito, /** @type {string} */ naoFeito) => umaPorVez(async () => {
    try {
      const r = /** @type {any} */ (await usoDoStudio.salvar(modulo, quem, pedido));
      if (!r.ok) { await avisar(naoFeito, comoFrase(fraseDaRecusa(def, r))); return null; }
      // A ação seguinte sobre o mesmo registro parte da versão nova; um lançamento novo não precisa esperar a lista.
      if (pedido.registro) await recarregar(); else void recarregar();
      // Guardado aqui, quem diz como ele ficou é o aparelho: a busca de agora pode não o trazer mais na lista.
      if (r.estado === "aguardando" && pedido.registro && pedido.acao !== "excluir") r.registro = await usoDoStudio.registro(modulo, quem, pedido.registro.id).catch(() => null);
      if (r.estado === "aguardando") notifySuccess(nomes.feminino ? t("studio.guardadaNoAparelho", "Guardada no aparelho") : t("studio.guardadoNoAparelho", "Guardado no aparelho"), quandoSobe(r));
      else notifySuccess(feito, r.fotos_depois ? quandoSobe(r) : undefined);
      for (const a of r.avisos ?? []) notifyWarning(t("common.atencao", "Atenção"), comoFrase(fraseDaFalha(def, a)));
      return r;
    } catch {
      await avisar(naoFeito, t("studio.tenteDeNovo", "Confira a internet e tente de novo."));
      return null;
    }
  });
  const salvar = async (/** @type {{ entrada: any, copias: any, arquivos: any[] }} */ o) => {
    const r = await fazer({ acao: registro ? "alterar" : "criar", registro, ...o }, nomes.feminino ? t("studio.salva", "Salva") : t("studio.salvo", "Salvo"), t("studio.naoSalvou", "Não foi salvo"));
    if (!r) return;
    if (registro) { if (r.registro) c.setEditingItem(r.registro); c.setIsEditing(false); } else if (volta) ida.voltar(); else c.closeForm();
  };
  const agir = async (/** @type {"confirmar"|"aprovar"|"recusar"|"cancelar"} */ acao, /** @type {any} */ r, /** @type {string} */ motivo = "") => {
    const nome = nomeDesteRegistro(def, r);
    const feito = { confirmar: t("studio.feitoConfirmar", "{{nome}}: confirmação feita", { nome }), aprovar: t("studio.feitoAprovar", "{{nome}}: aprovação feita", { nome }), recusar: t("studio.feitoRecusar", "{{nome}}: recusa feita", { nome }), cancelar: t("studio.feitoCancelar", "{{nome}}: cancelamento feito", { nome }) }[acao];
    const pronto = await fazer({ acao, registro: r, ...(motivo ? { motivo } : {}) }, feito, t("studio.naoDeuCerto", "Não deu certo"));
    if (!pronto) return;
    setPedindoMotivo(null);
    // O registro que veio de uma ligação pode não estar na lista: a tela segue o que o servidor devolveu.
    if (pronto.registro && registro?.id === pronto.registro.id) c.setEditingItem(pronto.registro);
  };
  /** Um registro novo com o que serve deste. */
  const duplicar = () => umaPorVez(async () => {
    if (!um) return;
    const comeco = await usoDoStudio.duplicar(modulo, quem, um);
    setVindo(null);
    openNew();
    setEditingItem(/** @type {any} */ ({ _comeco: comeco }));
  });
  /** Um registro novo que já nasce no dia, ou na coluna, em que a pessoa tocou. @param {Record<string, any>} entrada */
  const incluirCom = (entrada) => { setVindo(null); openNew(); setEditingItem(/** @type {any} */ ({ _comeco: { entrada } })); };
  /** Quem está aqui preenche este campo num registro novo? O que uma condição ainda esconde nele não seria gravado. @param {string} campoId */
  const preenche = (campoId) => { const x = campoDe(def, campoId); const novo = () => ({ valores: entradaInicial(def, { hoje: quem.hoje, fuso: quem.fuso, agora: new Date().toISOString(), usuario: quem.usuario, grupos: modulo.grupos ?? null }) }); return pode(null, "criar") && x && !campoAutomatico(x) && !x.copiado_de && x.oculto !== true && x.visivel !== false && x.somente_leitura !== true && podeEditarCampo(x, modulo.grupos ?? null) && apareceNoRegistro(def, x, novo(), quem.hoje) ? x : null; };
  /** @param {string} coluna */
  const incluirNoQuadro = (coluna) => {
    const campo = campoDaVisao("quadro");
    // Etapa se passa, não se escolhe: tudo começa na primeira.
    if (etapasDe(def)?.campo === campo) return coluna === etapasDe(def)?.inicial && pode(null, "criar") ? () => incluirCom({}) : null;
    const x = coluna === SEM_VALOR ? null : preenche(campo);
    return x && x.opcoes?.some((/** @type {any} */ o) => o.id === coluna && o.inativa !== true) ? () => incluirCom({ [campo]: coluna }) : null;
  };
  /** A planilha e a folha saem como a lista está: as colunas à vista, na ordem delas, e as linhas que passaram pelos filtros, na ordem da tela. */
  const colunasAVista = () => {
    const { colunasOrdem, colunasVisiveis } = loadCadastroBase1ColumnPrefs(preferencias, colunas);
    const porId = new Map(colunas.map((x) => [x.id, x]));
    return colunasOrdem.filter((id) => colunasVisiveis.includes(id)).flatMap((id) => porId.get(id) ?? []);
  };
  const linhasAVista = () => { const naLista = new Map(linhas.map((r) => [r.id, r])); return (mostradas ?? linhas).flatMap((r) => naLista.get(r.id) ?? []); };
  const exportar = () => {
    if (!completo || pagina?.cortada) notifyWarning(t("common.atencao", "Atenção"), recado ?? t("studio.exportaSoOsDaqui", "Vão só os registros que estão neste aparelho."));
    exportCadastroCsv(`${lista.nome}.csv`, colunasAVista(), linhasAVista(), (r, id) => textoDaCelula(def, r, id));
  };
  const excluir = async (/** @type {string[]} */ ids) => {
    const quais = ids.map((id) => linhas.find((x) => x.id === id) ?? (registro?.id === id ? registro : null)).filter(Boolean);
    if (quais.length > 1) { await excluirVarios(quais); return; }
    if (quais[0] && !(await fazer({ acao: "excluir", registro: quais[0] }, t("studio.excluiu", "Excluído"), t("studio.naoExcluiu", "Não foi excluído")))) return;
    if (volta) ida.voltar(); else if (c.showForm) c.closeForm();
  };
  /**
   * Um por um: o que não dá para um não segura os outros; no fim, a tela diz quantos foram, quais ficaram e por quê.
   * @param {any[]} quais @param {any} pedido @param {(n: number) => string} feito @param {(n: number) => string} naoFeito
   */
  const emVarios = (quais, pedido, feito, naoFeito) => umaPorVez(async () => {
    /** @type {string[]} */ const ficaram = [];
    let [guardadosAqui, esperam, segurado] = [0, 0, null];
    for (const r of quais) {
      const x = /** @type {any} */ (await usoDoStudio.salvar(modulo, quem, { ...pedido, registro: r }).catch(() => null));
      if (!x?.ok) ficaram.push(`${r.titulo || nomeDesteRegistro(def, r)}: ${comoFrase(x ? fraseDaRecusa(def, x) : t("studio.tenteDeNovo", "Confira a internet e tente de novo."))}`);
      else if (x.estado === "aguardando") { guardadosAqui += 1; segurado = x.espera ?? segurado; }
      else if (x.registro?.situacao === "aguardando_aprovacao") esperam += 1;
    }
    await recarregar();
    const foram = quais.length - ficaram.length;
    if (foram) notifySuccess(feito(foram), guardadosAqui ? quandoSobe({ espera: segurado }) : esperam ? t("studio.esperamAprovacao", { one: "{{count}} espera aprovação.", other: "{{count}} esperam aprovação." }, { count: esperam }) : undefined);
    if (ficaram.length) await avisar(naoFeito(ficaram.length), [...ficaram.slice(0, 5), ...(ficaram.length > 5 ? [t("studio.eMaisQuantos", "e mais {{quantidade}}", { quantidade: ficaram.length - 5 })] : [])].join("\n"));
    return foram;
  });
  const excluirVarios = (/** @type {any[]} */ quais) => emVarios(quais, { acao: "excluir" }, (count) => t("studio.excluiuVarios", { one: "{{count}} registro excluído", other: "{{count}} registros excluídos" }, { count }), (count) => t("studio.naoExcluiuVarios", { one: "{{count}} registro não foi excluído", other: "{{count}} registros não foram excluídos" }, { count }));
  const naoMudaram = (/** @type {number} */ count) => t("studio.naoMudaram", { one: "{{count}} registro não mudou", other: "{{count}} registros não mudaram" }, { count });
  const agirEmVarios = async (/** @type {"confirmar"|"aprovar"|"recusar"} */ acao, /** @type {any[]} */ quais, /** @type {string} */ motivo = "") => {
    const feito = (/** @type {number} */ count) => ({
      confirmar: () => t("studio.confirmouVarios", { one: "{{count}} registro confirmado", other: "{{count}} registros confirmados" }, { count }), aprovar: () => t("studio.aprovouVarios", { one: "{{count}} registro aprovado", other: "{{count}} registros aprovados" }, { count }),
      recusar: () => t("studio.recusouVarios", { one: "{{count}} registro recusado", other: "{{count}} registros recusados" }, { count }),
    }[acao]());
    if ((await emVarios(quais, { acao, ...(motivo ? { motivo } : {}) }, feito, naoMudaram)) !== null) setPedindoMotivo(null);
  };
  /** @param {any[]} quais @param {string} etapa */
  const passar = async (quais, etapa) => {
    const nome = String(campoDe(def, etapasDe(def)?.campo)?.opcoes?.find((/** @type {any} */ o) => o.id === etapa)?.rotulo ?? "");
    if (quais.length > 1) await emVarios(quais, { acao: "passar", etapa }, (count) => t("studio.passouVarios", { one: "{{count}} registro passou para {{etapa}}", other: "{{count}} registros passaram para {{etapa}}" }, { count, etapa: nome }), naoMudaram);
    else {
      const r = await fazer({ acao: "passar", registro: quais[0], etapa }, t("studio.passou", "{{nome}}: agora em {{etapa}}", { nome: nomeDesteRegistro(def, quais[0]), etapa: nome }), t("studio.naoPassou", "Não mudou de etapa"));
      if (r?.registro && registro?.id === r.registro.id) c.setEditingItem(r.registro);
    }
    setPassando(null);
  };

  // O quadro: a etapa anda pela passagem; outra lista é uma mudança comum do campo.
  const ehEtapa = (/** @type {string} */ campoId) => etapasDe(def)?.campo === campoId;
  const destinosNoQuadro = (/** @type {any} */ r) => {
    const campo = /** @type {Record<string, any>} */ (campoDe(def, campoDaVisao("quadro")));
    if (ehEtapa(campo.id)) return paraOnde(r);
    if (!pode(r, "alterar") || campo.somente_leitura === true || campo.copiado_de || !podeEditarCampo(campo, modulo.grupos ?? null) || !apareceNoRegistro(def, campo, r, quem.hoje)) return [];
    return campo.opcoes.filter((/** @type {any} */ o) => o.inativa !== true && o.id !== colunaDoRegistro(def, campo.id, r));
  };
  /** Soltar um cartão enquanto o de antes ainda grava não é toque repetido: espera a vez. */
  const moverNoQuadro = async (/** @type {any} */ r, /** @type {string} */ para) => {
    while (ocupado.current) { await emCurso.current; await Promise.resolve(); }
    const campo = campoDaVisao("quadro");
    if (ehEtapa(campo)) return passar([r], para);
    return fazer({ acao: "alterar", registro: r, entrada: { [campo]: para === SEM_VALOR ? null : para } }, nomes.feminino ? t("studio.salva", "Salva") : t("studio.salvo", "Salvo"), t("studio.naoSalvou", "Não foi salvo"));
  };

  // Com vários marcados, a ação aparece se servir a algum; quem não puder é dito no fim.
  const alguem = (/** @type {string} */ acao) => marcados.some((r) => pode(r, acao));
  const varios = marcados.length > 1;
  const acoes = [
    alguem("confirmar") ? { key: "confirmar", label: t("common.confirmar", "Confirmar"), Icone: Confirmar, simbolo: sfDaAcao("salvar"), onSelect: () => void (varios ? agirEmVarios("confirmar", marcados) : agir("confirmar", um)) } : null,
    alguem("aprovar") ? { key: "aprovar", label: t("studio.aprovar", "Aprovar"), Icone: Aprovar, simbolo: sfDaAcao("aprovar"), onSelect: () => void (varios ? agirEmVarios("aprovar", marcados) : agir("aprovar", um)) } : null,
    alguem("recusar") ? { key: "recusar", label: t("studio.recusar", "Recusar"), Icone: Recusar, simbolo: sfDaAcao("fechar"), onSelect: () => setPedindoMotivo({ acao: "recusar", registros: marcados }) } : null,
    // Com o registro aberto, as etapas já estão nele.
    !c.showForm && marcados.some((r) => paraOnde(r).length) ? { key: "passar", label: t("studio.passarDeEtapa", "Passar de etapa"), Icone: Passar, simbolo: sfDaAcao("trocarImplemento"), onSelect: () => setPassando(marcados) } : null,
  ].flatMap((x) => (x ? [x] : []));
  const podeCriar = pode(null, "criar");
  const lancou = useRef(false);
  useEffect(() => {
    if (!lancar) { lancou.current = false; return; }
    if (lancou.current) return;
    lancou.current = true;
    if (podeCriar) {
      openNew();
      if (ida.entrada) setEditingItem(/** @type {any} */ ({ _comeco: { entrada: ida.entrada } }));
      setVindo(ida.de ? { id: "novo", nome: ida.de.nome } : null);
    }
    aoAbrirLancamento();
  }, [lancar, podeCriar, openNew, setEditingItem, ida, aoAbrirLancamento]);
  const guardados = linhas.filter(soNesteAparelho).length;
  const pagina = /** @type {any} */ (cliente.getQueryData([...chave, c.chrome.appliedSearch, c.chromeFooter.pageSize]))?.pages?.[0];
  const completo = pagina?.completo !== false;
  // Soma o que está à vista; o que foi cancelado não conta.
  const totais = completo ? lista.totais.map((/** @type {string} */ id) => somaDoCampo(def, id, mostradas ?? [])) : [];

  // Editar parte sempre do registro de agora, e não do que estava aberto antes de confirmar, recusar ou salvar.
  const editar = () => { if (registro && !c.isEditing) c.setEditingItem(registro); return c.handleEditSelected(); };

  const recado = pagina?.parcial && online ? t("studio.listaParcial", "Não deu para falar com o servidor. Aqui está só o que ficou guardado neste aparelho.")
    : pagina?.cortada ? t("studio.listaCortada", "Aqui estão os {{quantidade}} registros mais novos. Para achar os outros, use a busca.", { quantidade: numeroNaTela(linhas.length) }) : null;
  const esperando = comEfeito && online && !c.showForm;
  // D-PROD-812: o que espera a pessoa mandar, ou o Wi-Fi, tem o botão aqui.
  const segura = politica.sincronizar === "manual" || politica.arquivos_so_wifi === true;
  const aviso = online && !recado && !esperando && !segura && quem.ambiente !== "teste" ? null : (
    <>
      {quem.ambiente === "teste" ? <AvisoDeTeste acao={acaoDoTeste} /> : null}
      {online ? null : <p className="mk-uso__faixa" role="status" data-testid="uso-sem-internet"><SemInternet className="h-4 w-4" aria-hidden /> <span>{avisoSemInternet(def, guardados, politica.criar === true && podeCriar)}</span></p>}
      {recado ? <p className="mk-uso__faixa" role="status" data-testid="uso-recado"><span>{recado}</span></p> : null}
      {segura ? <EsperandoEnvio modulo={modulo} quem={quem} online={online} /> : null}
      {esperando ? <EsperandoDoModulo moduloId={modulo.id} empresaId={quem.empresa_id} ver={vendoProntos} setVer={setVendoProntos} /> : null}
    </>
  );
  return (
    <div className="mk-uso" data-permissao-explicita="" data-testid="uso-do-modulo">
      <CadastroBase1Screen
        workspaceTitle={quem.ambiente === "teste" ? t("studio.emTesteTitulo", "{{nome}} (experimentando)", { nome: lista.nome }) : lista.nome}
        searchPlaceholder={t("studio.buscarNoModulo", "Buscar {{nome}}…", { nome: nomes.varios })}
        createLabel={nomes.novo}
        createText={nomes.novo}
        attachDisabledReason=""
        formId={FORMULARIO}
        columnsForCardsToolbar={visiveis}
        controller={{
          ...c, handleEditSelected: editar, handleDuplicateSelected: () => void duplicar(),
          // Desistir do lançamento que uma ligação abriu volta ao registro de onde se veio.
          cancelForm: volta && !registro ? ida.voltar : c.cancelForm,
          // O quadro e o calendário rolam como os cartões; a caixa da tabela não rola, quem rola é a grade.
          ...(especial ? { chrome: { ...c.chrome, viewMode: "cards" } } : {}),
          onViewModeChange: (/** @type {string} */ modo) => { if (modo === "table" || modo === "cards") verComo({ visao: modo === "cards" ? "cartoes" : "tabela" }); c.onViewModeChange(modo); },
          handleClearFilters: () => { guardadas.soltar(); c.handleClearFilters(); },
          searchSuggestions: sugestoes, handleSearchSuggestionPick: escolherSugestao,
          // Sem a permissão de exportar, o botão não aparece; o administrador tem todas.
          exportCsv: modulo.acoes.includes("exportar") && especial !== "painel" ? exportar : undefined,
          printData: { ...c.printData, get columns() { return colunasAVista(); }, get rows() { return linhasAVista(); } },
          chromeFooter: { ...c.chromeFooter, onPageSizeChange: undefined, onLoadMore: undefined },
        }}
        listErrorMessage={naoAbriu(c.listaQueryError)}
        contagemNomes={nomes}
        recordMigalha
        recordSubtitulo={online ? undefined : { texto: t("common.semInternet", "Sem internet"), semInternet: true }}
        resumoExtra={totais.length ? totais.map((x) => <span key={x.id}>{x.rotulo} <b>{x.texto}</b></span>) : null}
        listBanner={celular ? null : aviso}
        recordForm={c.showForm ? <RegistroDoModulo key={`${c.formEpoch}:${registro?.id ?? "novo"}:${c.isEditing ? "e" : "v"}`} modulo={modulo} quem={quem} registro={registro} editando={c.isEditing} formId={FORMULARIO} aoSalvar={salvar} aoEsperar={umaPorVez} destinos={registro ? paraOnde(registro) : []} aoPassar={(etapa) => void passar([registro], etapa)} ocupado={salvando} online={online} comeco={/** @type {any} */ (c.editingItem)?._comeco ?? null} volta={volta && { nome: volta.nome, aoVoltar: ida.voltar }} aoIr={irPara} /> : null}
        permissaoExplicita
        showCreate={podeCriar}
        showEdit={!um || pode(um, "alterar")}
        showDelete={marcados.length > 0 && marcados.every((r) => pode(r, "excluir"))}
        showDuplicate={podeCriar}
        // Com um registro aberto, o Imprimir de sempre faz a ficha dele; na lista, a lista.
        onPrint={registro ? () => setImprimindo(registro) : undefined}
        extraToolbar={acoes.length ? acoes.map(({ key, label, Icone, onSelect }) => (
          <PillBtn key={key} tone="gray" className="mg-act-ic mg-toolbar__action--wide" onClick={onSelect} disabled={salvando} aria-label={label} title={label} data-testid={`uso-${key}`}><Icone className="h-4 w-4" aria-hidden /></PillBtn>
        )) : null}
        extraToolbarNoFlutuante={(salvando ? [] : acoes).map(({ key, label, Icone, onSelect }) => ({ key, label, icon: <Icone />, onSelect }))}
        additionalMoreActions={[...(aoImportar && podeCriar && online ? [{ key: "importar-planilha", label: t("importer.importarPlanilha", "Importar planilha"), simbolo: sfDaAcao("importar"), onSelect: aoImportar }] : []), ...(esperando ? [{ key: "prontos", label: t("automation.lancamentosProntos", "Lançamentos prontos"), simbolo: sfDaAcao("historico"), onSelect: () => setVendoProntos(true) }] : []), ...(um && pode(um, "cancelar") ? [{ key: "cancelar-registro", disabled: salvando, label: t("studio.cancelarEste", "Cancelar {{nome}}", { nome: nomeDesteRegistro(def, um) }), simbolo: sfDaAcao("fechar"), icon: <Recusar className="h-4 w-4" />, onSelect: () => setPedindoMotivo({ acao: "cancelar", registros: [um] }) }] : []),
          ...(guardadas.disponivel && !c.showForm && especial !== "painel" ? [{ key: "guardar-visao", label: t("studio.guardarVisao", "Guardar esta visão"), simbolo: sfDaAcao("filtrar"), icon: <Filtrar className="h-4 w-4" />, onSelect: () => guardadas.setJanela("nova") }] : [])]}
        deleteDialog={{
          title: t("studio.excluirPergunta", "Excluir?"), descriptionOne: um ? t("studio.excluirUm", "{{nome}} sai da lista.", { nome: nomeDesteRegistro(def, um) }) : "",
          descriptionMany: (n) => t("studio.excluirVarios", { one: "{{count}} registro sai da lista.", other: "{{count}} registros saem da lista." }, { count: n }),
        }}
        listSlot={(
          <>
          {/* No celular o aviso fica entre os filtros e a lista; com um registro aberto, quem diz é o topo. */}
          {celular ? aviso : null}
          <BarraDasVisoesGuardadas guardadas={guardadas} />
          <BarraDeVisoes
            formas={[{ id: "lista", campos: [] }, ...(["quadro", "calendario"]).flatMap((id) => { const qual = /** @type {"quadro"|"calendario"} */ (id); return visoes[qual].length ? [{ id: qual, campos: visoes[qual] }] : []; }), ...(temPainel ? [{ id: /** @type {const} */ ("painel"), campos: [] }] : [])]}
            atual={especial ?? "lista"} campo={especial && especial !== "painel" ? campoDaVisao(especial) : null}
            aoTrocar={(qual, campo) => {
              // No painel não se vê registro nenhum: os marcados na lista deixam de estar.
              if (qual === "painel") c.chrome.onSelectionChange([]);
              verComo(qual === "lista" ? { visao: c.chrome.viewMode === "cards" ? "cartoes" : "tabela" } : { visao: qual, ...(campo ? { [`${qual}_por`]: campo } : {}) });
            }}
          />
          {especial === "painel" ? <Suspense fallback={null}><PainelDaFonte fonte={`studio.${modulo.id}`} empresaId={quem.empresa_id} /></Suspense> : <TabelaDoModulo
            key={`${preferencias}:${lista.ordem.campo}:${lista.ordem.direcao}`}
            definicao={def}
            lista={lista}
            colunas={colunas}
            linhas={linhas}
            storageKey={preferencias}
            onOpen={c.handleEdit}
            onDisplayChange={aoMostrar}
            isLoading={c.isLoading}
            showConfigColunas={c.showConfigColunas}
            setShowConfigColunas={c.setShowConfigColunas}
            searchQuery=""
            matchesSearch={c.matchesSearch}
            resetFiltersKey={c.chrome.resetFiltersKey}
            filtrosExternos={daVisao}
            estadoRef={estadoDaLista}
            onSelectionChange={c.chrome.onSelectionChange}
            onFiltersActiveChange={c.chrome.setFiltersActive}
            viewMode={c.chrome.viewMode === "cards" ? "cards" : "table"}
            cardFields={c.cardsPrefs.cardFields}
            cardsPerRow={c.cardsPrefs.cardsPerRow}
            configureColumnsAnchorRef={c.configureColumnsAnchorRef}
            foto={foto}
            corpoProprio={especial === "quadro" ? ({ rows, selected, onToggle }) => (
              <QuadroDoModulo definicao={def} lista={completo ? lista : { ...lista, totais: [] }} campoId={campoDaVisao("quadro")} linhas={rows} marcados={selected} aoMarcar={onToggle} aoAbrir={c.handleEdit} destinos={destinosNoQuadro} aoMover={moverNoQuadro} aoIncluir={incluirNoQuadro} vazio={semRegistros(def)} />
            ) : especial === "calendario" ? ({ rows }) => <CalendarioDoModulo definicao={def} lista={lista} campoId={campoDaVisao("calendario")} linhas={rows} hoje={quem.hoje} fuso={quem.fuso} aoAbrir={c.handleEdit} aoIncluir={preenche(campoDaVisao("calendario"))?.tipo === "data" ? (dia) => incluirCom({ [campoDaVisao("calendario")]: dia }) : null} /> : undefined}
          />}
          </>
        )}
      />
      {imprimindo ? <ImpressaoDoRegistro modulo={modulo} quem={quem} registro={imprimindo} onFim={fimDaImpressao} /> : null}
      {guardadas.janela ? <JanelaDaVisao guardadas={guardadas} /> : null}
      {passando ? (
        <JanelaDePassar
          destinos={(campoDe(def, etapasDe(def)?.campo)?.opcoes ?? []).map((/** @type {any} */ o) => ({ id: o.id, rotulo: o.rotulo, quantos: passando.filter((r) => paraOnde(r).some((x) => x.id === o.id)).length })).filter((/** @type {any} */ o) => o.quantos)}
          total={passando.length} salvando={salvando} aoEscolher={(etapa) => void passar(passando, etapa)} aoFechar={() => setPassando(null)}
        />
      ) : null}
      {pedindoMotivo ? (
        <JanelaDoMotivo
          titulo={pedindoMotivo.acao === "recusar" ? t("studio.recusarPergunta", "Recusar {{nome}}?", { nome: pedindoMotivo.registros.length > 1 ? quantosRegistros(pedindoMotivo.registros.length) : nomeDesteRegistro(def, pedindoMotivo.registros[0]) }) : t("studio.cancelarPergunta", "Cancelar {{nome}}?", { nome: nomeDesteRegistro(def, pedindoMotivo.registros[0]) })}
          confirmar={pedindoMotivo.acao === "recusar" ? t("studio.recusar", "Recusar") : t("studio.cancelarRegistro", "Cancelar registro")}
          salvando={salvando}
          aoConfirmar={(motivo) => void (pedindoMotivo.acao === "recusar" && pedindoMotivo.registros.length > 1 ? agirEmVarios("recusar", pedindoMotivo.registros, motivo) : agir(pedindoMotivo.acao, pedindoMotivo.registros[0], motivo))}
          aoFechar={() => setPedindoMotivo(null)}
        />
      ) : null}
    </div>
  );
}
