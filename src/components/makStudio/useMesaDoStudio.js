import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { abrirConjunto, faltaTestar, ficouSemResposta, fraseDaRecusa, guardarRascunho, listarDoStudio, publicarConjunto } from "@/services/makStudioService";
import { CHAVES_DOS_MONTADORES } from "@/domain/makStudio/chaves";
import { CHAVE_DO_USO } from "@/services/usoDoStudioService";
import { novoIdDoAparelho } from "@/lib/offline/idDoAparelho";
import { hojeNoFuso } from "@/lib/diaCivil";
import { t } from "@/lib/i18n";
import { useFilaDeGravacao } from "./useFilaDeGravacao";
import { camposNovosDesde } from "@/domain/makStudio/textosDoStudio";
import { CATALOGO_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/maike.js";
import { MODELOS_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/modelos/index.js";
import { criarConversaSimulada } from "../../../compartilhado/makStudio/simulado/conversa.js";

/** @typedef {import("@/services/makStudioService").Conjunto} Conjunto @typedef {import("@/domain/makStudio/listaDoStudio").LinhaDoStudio} LinhaDoStudio */
/** @typedef {import("../../../compartilhado/makStudio/simulado/conversa.js").Mesa} Mesa */

export const CHAVE_DO_STUDIO = "mak-studio";
const daMesa = (/** @type {Mesa} */ mesa, /** @type {string} */ tipo) => mesa.pecas.find((p) => p.documento.tipo === tipo)?.documento ?? null;
/** A frase do núcleo, com maiúscula e ponto. @param {string} m */
const frase = (m) => `${m.charAt(0).toUpperCase()}${m.slice(1)}.`.replace(/\.\.$/, ".");
/** Os códigos com que a conversa se refere às peças gravadas. @param {Conjunto} conjunto */
const gravadas = (conjunto) => conjunto.pecas.map((p) => ({ chave: p.chave, id: p.definicao.id, versao: p.definicao.versao, documento: p.definicao.rascunho, publicados: p.publicados }));

/**
 * D-PROD-743 — a mesa de quem cria: o que está aberto, a proposta ainda não guardada e as mudanças, venham da conversa ou
 * da tela. As duas usam o mesmo caminho (`criarConversaSimulada`), e só `guardar` fala com o servidor.
 *
 * @param {{ linha: LinhaDoStudio|null, modulos: ReadonlyArray<{ id: string, nome: string, publicado: boolean }>, empresaId: string|null, aoGuardar: (id: string) => void }} o
 *   `linha`: o que está sendo aberto; `null` = nasce agora
 */
export function useMesaDoStudio({ linha, modulos, empresaId, aoGuardar }) {
  const cliente = useQueryClient();
  const hoje = hojeNoFuso(undefined);
  const mapa = useMemo(() => new Map(modulos.map((m) => [m.id, { nome: m.nome, publicado: m.publicado }])), [modulos]);
  // A tela é só de administradores, que abrem todos os cadastros.
  const conversa = useMemo(() => criarConversaSimulada({ hoje, modelos: MODELOS_DO_MAIKE, catalogo: CATALOGO_DO_MAIKE, podeAbrir: () => true, modulos: mapa }), [hoje, mapa]);
  const conversaRef = useRef(conversa);
  conversaRef.current = conversa;

  const aberto = useQuery({
    queryKey: [CHAVE_DO_STUDIO, "conjunto", linha?.id ?? null, linha?.aplicativo_id ?? null],
    queryFn: () => abrirConjunto(/** @type {LinhaDoStudio} */ (linha)),
    enabled: Boolean(linha), refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false,
  });
  const gravado = linha ? aberto.data ?? null : null;
  // A situação e os registros são os da lista de agora, que chega separada das peças.
  const conjunto = useMemo(() => (gravado && linha ? { ...gravado, linha } : null), [gravado, linha]);

  const [estado, setEstado] = useState(() => ({ mesa: conversa.mesa(), base: /** @type {Record<string, any>|null} */ (null) }));
  const atual = useRef(estado);
  /** O mesmo código enquanto a proposta é a mesma: repetir depois de uma queda não cria de novo. */
  const operacao = useRef(/** @type {string|null} */ (null));
  /** O que foi mandado criar e ficou sem resposta: pode já existir no servidor. */
  const semResposta = useRef(/** @type {{ operacao: string, pecas: any[] }|null} */ (null));
  const por = useCallback((/** @type {typeof estado} */ novo) => { atual.current = novo; operacao.current = null; setEstado(novo); }, []);

  /** Uma gravação por vez: a mudança feita enquanto outra grava espera a vez e parte do que ela deixou. */
  const { naVez, guardando } = useFilaDeGravacao();
  const linhaRef = useRef(linha);
  linhaRef.current = linha;

  // Chegou do servidor (abriu, guardou, publicou): a mesa recomeça do que está gravado.
  const deOnde = useRef(/** @type {Conjunto|null|undefined} */ (undefined));
  const recomecar = useCallback((/** @type {Conjunto|null} */ c) => { deOnde.current = c; semResposta.current = null; por(c ? { mesa: conversaRef.current.abrir(gravadas(c)), base: c.pecas.find((p) => p.chave === "modulo")?.definicao.rascunho ?? null } : { mesa: conversaRef.current.mesa(), base: null }); }, [por]);
  useEffect(() => { if (gravado !== deOnde.current) recomecar(gravado); }, [gravado, linha?.id, recomecar]);

  /** A primeira proposta de algo novo é a base: o que vier depois aparece como novo. @param {Mesa} mesa */
  const aceitar = useCallback((mesa) => {
    if (mesa === atual.current.mesa) return;
    por({ mesa, base: atual.current.mesa.pecas.length ? atual.current.base : daMesa(mesa, "modulo") });
  }, [por]);

  const dizer = useCallback((/** @type {string} */ fala, /** @type {string|undefined} */ secao) => {
    const r = conversaRef.current.dizer(atual.current.mesa, fala, { secao });
    if (!r.resposta.fora) aceitar(r.mesa);
    return r.resposta;
  }, [aceitar]);

  const pendentes = conversa.paraGuardar(estado.mesa);
  /** @returns {Promise<{ lancado: boolean, mensagem?: string, id?: string }>} */
  const guardarAgora = useCallback(async () => {
    /** @param {string} codigo @param {any[]} enviadas */
    const enviar = async (codigo, enviadas) => {
      const feitas = await guardarRascunho({ operacao: codigo, empresaId, pecas: enviadas });
      semResposta.current = null;
      por({ mesa: conversaRef.current.guardado(atual.current.mesa, enviadas, feitas), base: atual.current.base });
      return (feitas.find((f) => f.definicao.tipo === "modulo") ?? feitas[0]).definicao.id;
    };
    const perdida = semResposta.current;
    let criado = /** @type {string|null} */ (null);
    // O que foi mandado criar e ficou sem resposta vai de novo igual, com o mesmo código: se já nasceu, não nasce outro. O resto vai como mudança.
    if (perdida && perdida.operacao !== operacao.current) {
      try { criado = await enviar(perdida.operacao, perdida.pecas); } catch (e) {
        if (ficouSemResposta(e)) return { lancado: false, mensagem: t("studio.naoDeuParaGuardar", "Não deu para guardar agora. Confira a internet e tente de novo.") };
        semResposta.current = null;
      }
    }
    const pecas = conversaRef.current.paraGuardar(atual.current.mesa);
    if (!pecas.length && !criado) return { lancado: false, mensagem: t("studio.nadaParaGuardar", "Não há mudança para guardar.") };
    const codigo = operacao.current ??= novoIdDoAparelho();
    try {
      const feito = pecas.length ? await enviar(codigo, pecas) : criado;
      const id = String(linhaRef.current?.id ?? criado ?? feito);
      await Promise.all([[CHAVE_DO_STUDIO], [CHAVE_DO_USO], ...CHAVES_DOS_MONTADORES].map((queryKey) => cliente.invalidateQueries({ queryKey })));
      aoGuardar(id);
      return { lancado: true, id };
    } catch (e) {
      if (ficouSemResposta(e) && pecas.some((p) => p.id === undefined)) semResposta.current = { operacao: codigo, pecas };
      return { lancado: false, mensagem: fraseDaRecusa(e, t("studio.naoDeuParaGuardar", "Não deu para guardar agora. Confira a internet e tente de novo.")) };
    }
  }, [empresaId, por, cliente, aoGuardar]);
  const guardar = useCallback(() => naVez(guardarAgora), [naVez, guardarAgora]);

  /**
   * Mudanças feitas na tela, todas ou nenhuma. Sem proposta da conversa no ar, já ficam guardadas; com ela, entram na mesma
   * proposta. @param {ReadonlyArray<readonly ["modulo"|"aplicativo", any[]]>} partes @returns {Promise<string|null>} o que impediu
   */
  const mudarJuntos = useCallback((partes) => naVez(async () => {
    const antes = atual.current;
    const tinhaProposta = conversaRef.current.paraGuardar(antes.mesa).length > 0;
    let mesa = antes.mesa;
    for (const [tipo, alteracoes] of partes) {
      const r = conversaRef.current.mudar(mesa, tipo, alteracoes);
      if (r.problemas.length) return frase(r.problemas[0].mensagem);
      mesa = r.mesa;
    }
    aceitar(mesa);
    if (tinhaProposta) return null;
    const feito = await guardarAgora();
    if (feito.lancado) return null;
    // Só esta mudança sai: o que a conversa pôs na mesa enquanto isso continua.
    if (atual.current.mesa === mesa) por(antes);
    // O servidor pode ter gravado sem conseguir responder, ou outra pessoa mudou: a mesa recomeça do que está lá.
    await cliente.invalidateQueries({ queryKey: [CHAVE_DO_STUDIO] });
    return feito.mensagem ?? null;
  }), [aceitar, naVez, guardarAgora, por, cliente]);
  const mudar = useCallback((/** @type {"modulo"|"aplicativo"} */ tipo, /** @type {any[]} */ alteracoes) => mudarJuntos([[tipo, alteracoes]]), [mudarJuntos]);

  /** Começa algo novo: em branco, de um modelo, ou o aplicativo do módulo que está aberto. @param {(c: typeof conversa, mesa: Mesa) => Mesa} fazer */
  const comecar = useCallback((fazer) => aceitar(fazer(conversaRef.current, atual.current.mesa)), [aceitar]);

  /**
   * Publica o que está guardado agora no servidor; se há proposta, ela é guardada antes. @param {"teste"|"todos"} para
   * @returns {Promise<{ ok: boolean, numero?: number|null, mudou?: boolean, modulo?: string, emTeste?: boolean, motivo?: string, mensagem?: string }>} `numero` nulo = nada mudou;
   *   `emTeste`: há uma versão do `modulo` só para testar
   */
  const publicar = useCallback(async (/** @type {"teste"|"todos"} */ para) => /** @type {Promise<{ ok: boolean, numero?: number|null, mudou?: boolean, modulo?: string, emTeste?: boolean, motivo?: string, mensagem?: string }>} */ (naVez(async () => {
    let id = linhaRef.current?.id;
    if (conversaRef.current.paraGuardar(atual.current.mesa).length) {
      const g = await guardarAgora();
      if (!g.lancado) return { ok: false, motivo: "recusado", mensagem: g.mensagem ?? "" };
      id = g.id;
    }
    try {
      const esta = (await listarDoStudio()).linhas.find((l) => l.id === id);
      if (!esta) return { ok: false, motivo: "recusado", mensagem: t("studio.naoAcheiOModulo", "Não achei este módulo. Volte para a lista e abra de novo.") };
      const agora = await abrirConjunto(esta);
      if (para === "todos" && faltaTestar(agora)) return { ok: false, motivo: "falta_testar", mensagem: t("studio.testeAntes", "Falta testar o que está no rascunho. Toque em Testar, faça um lançamento e publique depois.") };
      const feito = await publicarConjunto(agora, para, empresaId);
      const m = agora.pecas.find((p) => p.chave === "modulo")?.definicao;
      return { ok: true, ...feito, ...(m ? { modulo: String(m.id), emTeste: feito.numero !== null || m.versao_teste !== m.versao_real } : {}) };
    } catch (e) {
      return { ok: false, motivo: "recusado", mensagem: fraseDaRecusa(e, t("studio.naoDeuParaPublicar", "Não deu para publicar agora. Confira a internet e tente de novo.")) };
    } finally {
      await Promise.all([[CHAVE_DO_STUDIO], [CHAVE_DO_USO], ...CHAVES_DOS_MONTADORES].map((queryKey) => cliente.invalidateQueries({ queryKey })));
    }
  })), [naVez, guardarAgora, empresaId, cliente]);

  const modulo = daMesa(estado.mesa, "modulo");
  return {
    carregando: Boolean(linha) && aberto.isPending, erro: aberto.data ? null : aberto.error, tentarDeNovo: aberto.refetch, conjunto,
    modulo, aplicativo: daMesa(estado.mesa, "aplicativo"), base: estado.base, hoje, modulos: mapa,
    novos: modulo ? camposNovosDesde(modulo, estado.base).map((c) => c.id) : [],
    /** Em que outros módulos o servidor já deixa um lançamento pronto; fora daí, é só simulado. */
    efeitosLigados: /** @type {string[]} */ (gravado?.pecas.find((p) => p.chave === "modulo")?.efeitos_ligados ?? []),
    /** Proposta de algo que ainda não existe no servidor. */
    nasce: estado.mesa.pecas.length > 0 && estado.mesa.pecas.every((p) => p.id === undefined),
    pendente: pendentes.length > 0, guardando, dizer, mudar, mudarJuntos, guardar, publicar, comecar, descartar: () => { recomecar(gravado); if (linha) void aberto.refetch(); },
    /** O que a última fala deixou na mesa, sem esperar a tela redesenhar. */
    agora: () => ({ modulo: daMesa(atual.current.mesa, "modulo"), aplicativo: daMesa(atual.current.mesa, "aplicativo"), base: atual.current.base, temAlgo: atual.current.mesa.pecas.length > 0 }),
  };
}
/** @typedef {ReturnType<typeof useMesaDoStudio>} MesaDoStudio */
