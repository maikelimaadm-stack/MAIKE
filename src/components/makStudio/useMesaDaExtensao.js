import { useCallback, useEffect, useMemo, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CHAVE_DO_STUDIO } from "./useMesaDoStudio";
import { useFilaDeGravacao } from "./useFilaDeGravacao";
import { useHistoricoDaMesa } from "./useHistoricoDaMesa";
import { abrirConjunto, criarExtensao, fraseDaRecusa, guardarAlteracoes, publicarExtensao, trocarRascunho } from "@/services/makStudioService";
import { CHAVE_DO_USO } from "@/domain/makStudio/chaves";
import { novoIdDoAparelho } from "@/lib/offline/idDoAparelho";
import { hojeNoFuso } from "@/lib/diaCivil";
import { t } from "@/lib/i18n";
import { OPERACOES_DA_EXTENSAO, aplicarNaDefinicao } from "../../../compartilhado/makStudio/alteracoes.js";
import { conferirExtensao, extensaoVazia, moduloDaExtensao } from "../../../compartilhado/makStudio/extensao.js";
import { CATALOGO_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/maike.js";

/** @typedef {import("@/services/makStudioService").Conjunto} Conjunto @typedef {import("@/domain/makStudio/listaDoStudio").LinhaDoStudio} LinhaDoStudio */
/** O que se diz na hora de salvar o campo; o resto só impede publicar e aparece em Versões. */
const NA_HORA = ["nome_repetido", "nome_do_sistema", "cadastro_de_uma_fazenda", "limite", "tipo_so_de_modulo"];
/** @param {string} m */
const frase = (m) => `${m.charAt(0).toUpperCase()}${m.slice(1)}.`.replace(/\.\.$/, ".");

/**
 * D-PROD-749 — a mesa de quem cria campos num cadastro que já existe. Tem a forma da mesa dos módulos no que as abas usam
 * (`modulo`, `mudar`, `conjunto`), mas sem conversa nem proposta: cada mudança já fica guardada no rascunho.
 * @param {{ cadastro: { alvo: string, pagina: string, nome: string }, linha: LinhaDoStudio|null, modulos: ReadonlyArray<{ id: string, nome: string, publicado: boolean, paraTodos?: boolean }>, empresaId: string|null, aoGuardar: (id: string) => void }} o
 *   `linha`: a que existe; `null` = nasce com o primeiro campo
 */
export function useMesaDaExtensao({ cadastro, linha, modulos, empresaId, aoGuardar }) {
  const cliente = useQueryClient();
  const aberto = useQuery({
    queryKey: [CHAVE_DO_STUDIO, "conjunto", linha?.id ?? null, null], queryFn: () => abrirConjunto(/** @type {LinhaDoStudio} */ (linha)),
    enabled: Boolean(linha), refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false,
  });
  const conjunto = useMemo(() => (linha && aberto.data ? { ...aberto.data, linha } : null), [linha, aberto.data]);
  const peca = conjunto?.pecas[0] ?? null;
  const documento = useMemo(() => peca?.definicao.rascunho ?? extensaoVazia(cadastro.nome, cadastro.alvo), [peca, cadastro]);
  const modulo = useMemo(() => moduloDaExtensao(documento), [documento]);
  const mapa = useMemo(() => new Map(modulos.map((m) => [m.id, { nome: m.nome, publicado: m.publicado, paraTodos: m.paraTodos }])), [modulos]);
  const { naVez, guardando } = useFilaDeGravacao();
  /** Quem saiu enquanto gravava não é trazido de volta. */
  const aqui = useRef(true);
  useEffect(() => { aqui.current = true; return () => { aqui.current = false; }; }, []);
  /** O que o servidor devolveu por último, que a tela ainda pode não ter recebido. */
  const gravada = useRef(/** @type {{ definicao: any, publicados: string[] }|null} */ (null));
  const pecaRef = useRef(peca);
  pecaRef.current = peca;
  /** A mesma mudança repetida depois de uma queda leva o mesmo código, e não entra duas vezes. */
  const operacao = useRef({ mudanca: "", id: "" });
  const reler = useCallback(() => Promise.all([CHAVE_DO_STUDIO, CHAVE_DO_USO].map((k) => cliente.invalidateQueries({ queryKey: [k] }))), [cliente]);

  const { tem: temPasso, anotar, andar: andarNoHistorico } = useHistoricoDaMesa();
  /** A mais nova das duas: a que a tela recebeu e a que o servidor acabou de devolver. */
  const pecaDeAgora = () => { const daTela = pecaRef.current; return gravada.current && gravada.current.definicao.versao > (daTela?.definicao.versao ?? 0) ? gravada.current : daTela; };

  const mudar = useCallback((/** @type {string} */ _tipo, /** @type {any[]} */ alteracoes) => naVez(async () => {
    const peca = pecaDeAgora();
    const documento = peca?.definicao.rascunho ?? extensaoVazia(cadastro.nome, cadastro.alvo);
    const r = aplicarNaDefinicao(documento, alteracoes, { operacoes: OPERACOES_DA_EXTENSAO, publicados: peca?.publicados ?? [] });
    if (r.ok !== true) return frase(r.problemas[0].mensagem);
    const contexto = { catalogo: CATALOGO_DO_MAIKE, modulos: mapa };
    const antes = new Set(conferirExtensao(documento, contexto).problemas.map((p) => `${p.codigo}:${p.mensagem}`));
    const problema = conferirExtensao(r.definicao, contexto).problemas.find((p) => (p.impede === "rascunho" || NA_HORA.includes(p.codigo)) && !antes.has(`${p.codigo}:${p.mensagem}`));
    if (problema) return frase(problema.mensagem);
    const mudanca = JSON.stringify([peca?.definicao.versao ?? 0, alteracoes]);
    if (operacao.current.mudanca !== mudanca) operacao.current = { mudanca, id: novoIdDoAparelho() };
    try {
      const comum = { operacao: operacao.current.id, empresaId };
      const definicao = peca ? (await guardarAlteracoes({ ...comum, id: peca.definicao.id, versao: peca.definicao.versao, alteracoes })).definicao : await criarExtensao({ ...comum, documento: r.definicao });
      gravada.current = { definicao, publicados: peca?.publicados ?? [] };
      anotar({ antes: { extensao: documento }, depois: { extensao: definicao.rascunho } });
      await reler();
      if (aqui.current) aoGuardar(definicao.id);
      return null;
    } catch (e) {
      await reler();
      return fraseDaRecusa(e, t("studio.naoDeuParaGuardar", "Não deu para guardar agora. Confira a internet e tente de novo."));
    }
  }), [naVez, cadastro, mapa, empresaId, reler, aoGuardar, anotar]);

  /** Desfaz ou refaz uma mudança desta visita, trocando o rascunho no servidor. @param {"desfazer"|"refazer"} sentido @returns {Promise<string|null>} o que impediu */
  const andar = useCallback((sentido) => naVez(() => {
    const peca = pecaDeAgora();
    if (!peca) return Promise.resolve(null);
    return andarNoHistorico(sentido, { extensao: peca.definicao.rascunho }, async (para) => {
      try {
        const definicao = await trocarRascunho({ operacao: novoIdDoAparelho(), empresaId, id: peca.definicao.id, versao: peca.definicao.versao, documento: para.extensao });
        gravada.current = { definicao, publicados: peca.publicados };
        return { extensao: definicao.rascunho };
      } catch (e) {
        return fraseDaRecusa(e, t("studio.naoDeuParaGuardar", "Não deu para guardar agora. Confira a internet e tente de novo."));
      } finally {
        await reler();
      }
    });
  }), [naVez, andarNoHistorico, empresaId, reler]);

  /** Vale para todos de uma vez. @returns {Promise<{ ok: boolean, mudou?: boolean, mensagem?: string }>} */
  const publicar = useCallback(() => naVez(async () => {
    if (!linha) return { ok: false, mensagem: t("studio.crieUmCampoAntes", "Crie pelo menos um campo antes de publicar.") };
    try {
      return { ok: true, mudou: await publicarExtensao(linha, empresaId) };
    } catch (e) {
      return { ok: false, mensagem: fraseDaRecusa(e, t("studio.naoDeuParaPublicar", "Não deu para publicar agora. Confira a internet e tente de novo.")) };
    } finally {
      await reler();
    }
  }), [naVez, linha, empresaId, reler]);

  return {
    cadastro, carregando: Boolean(linha) && aberto.isPending, erro: aberto.data ? null : aberto.error, tentarDeNovo: aberto.refetch,
    conjunto, modulo, hoje: hojeNoFuso(undefined), modulos: mapa, novos: /** @type {string[]} */ ([]), pendente: false, guardando, mudar, publicar, andar, temPasso,
    documento, efeitosLigados: /** @type {string[]} */ ([]),
  };
}
/** @typedef {ReturnType<typeof useMesaDaExtensao>} MesaDaExtensao */
