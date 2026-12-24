import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { abrirConjunto, faltaTestar, ficouSemResposta, fraseDaRecusa, guardarRascunho, listarDoStudio, publicarConjunto, trocarRascunho } from "@/services/makStudioService";
import { CHAVES_DOS_MONTADORES } from "@/domain/makStudio/chaves";
import { CHAVE_DO_USO } from "@/services/usoDoStudioService";
import { novoIdDoAparelho } from "@/lib/offline/idDoAparelho";
import { hojeNoFuso } from "@/lib/diaCivil";
import { t } from "@/lib/i18n";
import { useFilaDeGravacao } from "./useFilaDeGravacao";
import { useHistoricoDaMesa } from "./useHistoricoDaMesa";
import { camposNovosDesde } from "@/domain/makStudio/textosDoStudio";
import { iguais } from "../../../compartilhado/makStudio/constantes.js";
import { CATALOGO_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/maike.js";
import { MODELOS_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/modelos/index.js";
import { criarConversaSimulada } from "../../../compartilhado/makStudio/simulado/conversa.js";

/** @typedef {import("@/services/makStudioService").Conjunto} Conjunto @typedef {import("@/domain/makStudio/listaDoStudio").LinhaDoStudio} LinhaDoStudio */
/** @typedef {import("../../../compartilhado/makStudio/simulado/conversa.js").Mesa} Mesa */

export const CHAVE_DO_STUDIO = "mak-studio";
const daMesa = (/** @type {Mesa} */ mesa, /** @type {string} */ tipo) => mesa.pecas.find((p) => p.documento.tipo === tipo)?.documento ?? null;
/** @param {Mesa} mesa @returns {Record<string, any>} */
const documentosDa = (mesa) => Object.fromEntries(mesa.pecas.map((p) => [p.chave, p.documento]));
/** A frase do núcleo, com maiúscula e ponto. @param {string} m */
const frase = (m) => `${m.charAt(0).toUpperCase()}${m.slice(1)}.`.replace(/\.\.$/, ".");
/** Os códigos com que a conversa se refere às peças gravadas. @param {Conjunto} conjunto */
const gravadas = (conjunto) => conjunto.pecas.map((p) => ({ chave: p.chave, id: p.definicao.id, versao: p.definicao.versao, documento: p.definicao.rascunho, publicados: p.publicados }));

/**
 * D-PROD-743 — a mesa de quem cria: o que está aberto, a proposta ainda não guardada e as mudanças, venham da conversa ou
 * da tela. As duas usam o mesmo caminho (`criarConversaSimulada`), e só `guardar` fala com o servidor.
 *
 * @param {{ linha: LinhaDoStudio|null, modulos: ReadonlyArray<{ id: string, nome: string, publicado: boolean, paraTodos?: boolean }>, empresaId: string|null, aoGuardar: (id: string) => void }} o
 *   `linha`: o que está sendo aberto; `null` = nasce agora
 */
export function useMesaDoStudio({ linha, modulos, empresaId, aoGuardar }) {
  const cliente = useQueryClient();
  const hoje = hojeNoFuso(undefined);
  const mapa = useMemo(() => new Map(modulos.map((m) => [m.id, { nome: m.nome, publicado: m.publicado, paraTodos: m.paraTodos }])), [modulos]);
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

  /** `cartao`: o que está por guardar tem um cartão da conversa esperando o Confirmar. */
  const [estado, setEstado] = useState(() => ({ mesa: conversa.mesa(), base: /** @type {Record<string, any>|null} */ (null), cartao: false }));
  const atual = useRef(estado);
  /** O mesmo código enquanto a proposta é a mesma: repetir depois de uma queda não cria de novo. */
  const operacao = useRef(/** @type {string|null} */ (null));
  /** O que foi mandado criar e ficou sem resposta: pode já existir no servidor. */
  const semResposta = useRef(/** @type {{ operacao: string, pecas: any[] }|null} */ (null));
  const por = useCallback((/** @type {typeof estado} */ novo) => { atual.current = novo; operacao.current = null; setEstado(novo); }, []);
  const historico = useHistoricoDaMesa();
  const { anotar, limpar: esquecer } = historico;
  /** Muda quando o servidor grava ou manda de novo: o que se guardou da mesa antes disso tem versão velha e não volta para ela. */
  const geracao = useRef(0);
  /** Anota o que acabou de mudar. Peça que nasce ou some não se desfaz: para isso há o Descartar. @param {typeof estado} antes @param {typeof estado} depois @param {number} de a geração de quando mudou */
  const lembrar = useCallback((antes, depois, de) => {
    const [a, d] = [documentosDa(antes.mesa), documentosDa(depois.mesa)];
    if (!Object.keys(a).length) return;
    if (iguais(Object.keys(a), Object.keys(d))) anotar({ antes: a, depois: d, volta: antes, vai: depois, de }); else esquecer();
  }, [anotar, esquecer]);

  /** Uma gravação por vez: a mudança feita enquanto outra grava espera a vez e parte do que ela deixou. */
  const { naVez, guardando } = useFilaDeGravacao();
  const linhaRef = useRef(linha);
  linhaRef.current = linha;
  /** Muda quando a pessoa sai: o que estava gravando termina, sem trazê-la de volta nem mexer no que ela abriu depois. */
  const visita = useRef(0);
  /** O que acabou de nascer nesta visita: vale até o endereço passar a ser o dele. */
  const nascido = useRef(/** @type {string|null} */ (null));
  /** A cópia e o que veio de um arquivo são trabalho da pessoa mesmo antes da primeira mudança. */
  const [copiado, setCopiado] = useState(false);
  useEffect(() => () => { visita.current += 1; }, []);

  // A aba aberta mora aqui: a tela recomeça ao criar o aplicativo e no primeiro Salvar, e a pessoa fica onde estava.
  const [aba, setAba] = useState(/** @type {{ de: string|null, id: string }|null} */ (null));
  const irParaAba = useCallback((/** @type {string} */ id) => setAba({ de: linhaRef.current?.id ?? null, id }), []);
  const idAberto = linha?.id ?? null;
  useEffect(() => { setAba((a) => (a && a.de !== idAberto ? null : a)); }, [idAberto]);

  // Chegou do servidor (abriu, guardou, publicou): a mesa recomeça do que está gravado.
  const deOnde = useRef(/** @type {Conjunto|null|undefined} */ (undefined));
  const recomecar = useCallback((/** @type {Conjunto|null} */ c) => { deOnde.current = c; semResposta.current = null; geracao.current += 1; por(c ? { mesa: conversaRef.current.abrir(gravadas(c)), base: c.pecas.find((p) => p.chave === "modulo")?.definicao.rascunho ?? null, cartao: false } : { mesa: conversaRef.current.mesa(), base: null, cartao: false }); }, [por]);
  /**
   * O que se pediu enquanto outra coisa gravava ou publicava ainda não está no servidor, e não pode sumir quando ele responde: se o rascunho
   * que chegou é o mesmo de onde a mesa partiu, só a versão muda. @param {Conjunto} c @returns {boolean} falso = não dá para juntar, e vale o que chegou
   */
  const juntar = useCallback((c) => {
    const { mesa, cartao } = atual.current;
    const daqui = (/** @type {Conjunto["pecas"][number]} */ q) => mesa.pecas.find((p) => p.chave === q.chave && p.id === q.definicao.id);
    if (!conversaRef.current.paraGuardar(mesa).length || !c.pecas.every((q) => daqui(q) && iguais(q.definicao.rascunho, mesa.gravadas[q.chave]))) return false;
    deOnde.current = c;
    if (c.pecas.some((q) => daqui(q)?.versao !== q.definicao.versao)) geracao.current += 1;
    por({
      mesa: { ...mesa, antes: null, publicados: { ...mesa.publicados, ...Object.fromEntries(c.pecas.map((q) => [q.chave, q.publicados])) }, pecas: mesa.pecas.map((p) => { const q = c.pecas.find((x) => x.chave === p.chave); return q ? { ...p, versao: q.definicao.versao } : p; }) },
      base: c.pecas.find((p) => p.chave === "modulo")?.definicao.rascunho ?? null, cartao,
    });
    return true;
  }, [por]);
  useEffect(() => { if (gravado !== deOnde.current && !(gravado && juntar(gravado))) recomecar(gravado); }, [gravado, linha?.id, recomecar, juntar]);

  /** A primeira proposta de algo novo é a base: o que vier depois aparece como novo. @param {Mesa} mesa @param {boolean} [comCartao] veio da conversa, que mostra o cartão */
  const aceitar = useCallback((mesa, comCartao = false) => {
    if (mesa === atual.current.mesa) return;
    por({ mesa, base: atual.current.mesa.pecas.length ? atual.current.base : daMesa(mesa, "modulo"), cartao: comCartao || atual.current.cartao });
  }, [por]);

  const dizer = useCallback((/** @type {string} */ fala, /** @type {string|undefined} */ secao) => {
    const antes = atual.current;
    const r = conversaRef.current.dizer(antes.mesa, fala, { secao });
    if (!r.resposta.fora) { aceitar(r.mesa, r.resposta.entendi.length > 0); lembrar(antes, atual.current, geracao.current); }
    return r.resposta;
  }, [aceitar, lembrar]);

  const pendentes = conversa.paraGuardar(estado.mesa);
  /** @returns {Promise<{ lancado: boolean, mensagem?: string, id?: string }>} */
  const guardarAgora = useCallback(async () => {
    const nesta = visita.current;
    const saiu = () => visita.current !== nesta;
    /** @param {string} codigo @param {any[]} enviadas */
    const enviar = async (codigo, enviadas) => {
      const feitas = await guardarRascunho({ operacao: codigo, empresaId, pecas: enviadas });
      if (!saiu()) {
        semResposta.current = null;
        geracao.current += 1;
        // O que nasceu agora trocou de código por dentro: os passos de antes não valem mais.
        if (enviadas.some((p) => p.id === undefined)) esquecer();
        const mesa = conversaRef.current.guardado(atual.current.mesa, enviadas, feitas);
        por({ mesa, base: atual.current.base, cartao: atual.current.cartao && conversaRef.current.paraGuardar(mesa).length > 0 });
      }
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
      if (!saiu()) {
        nascido.current = id;
        setAba((a) => a && { ...a, de: id });
        aoGuardar(id);
      }
      return { lancado: true, id };
    } catch (e) {
      if (!saiu() && ficouSemResposta(e) && pecas.some((p) => p.id === undefined)) semResposta.current = { operacao: codigo, pecas };
      return { lancado: false, mensagem: fraseDaRecusa(e, t("studio.naoDeuParaGuardar", "Não deu para guardar agora. Confira a internet e tente de novo.")) };
    }
  }, [empresaId, por, cliente, aoGuardar, esquecer]);
  const guardar = useCallback(() => naVez(guardarAgora), [naVez, guardarAgora]);

  /**
   * Mudanças feitas na tela, todas ou nenhuma. Sem proposta da conversa no ar, já ficam guardadas; com ela, entram na mesma
   * proposta. @param {ReadonlyArray<readonly ["modulo"|"aplicativo", any[]]>} partes @param {number} [nesta] @returns {Promise<string|null>} o que impediu
   */
  const mudarJuntos = useCallback((partes, nesta = visita.current) => naVez(async () => {
    // Saiu enquanto a mudança esperava a vez: ela era do que estava aberto, não do que está agora.
    if (visita.current !== nesta) return null;
    const antes = atual.current;
    const de = geracao.current;
    const tinhaProposta = conversaRef.current.paraGuardar(antes.mesa).length > 0;
    let mesa = antes.mesa;
    for (const [tipo, alteracoes] of partes) {
      const r = conversaRef.current.mudar(mesa, tipo, alteracoes);
      if (r.problemas.length) return frase(r.problemas[0].mensagem);
      mesa = r.mesa;
    }
    aceitar(mesa);
    const depois = atual.current;
    // O que a conversa propôs espera o Confirmar dela; o que se escolheu na tela já fica guardado com a primeira mudança.
    if (tinhaProposta && depois.cartao) { lembrar(antes, depois, de); return null; }
    const feito = await guardarAgora();
    if (feito.lancado) { if (visita.current === nesta) lembrar(antes, depois, de); return null; }
    // Só esta mudança sai: o que a conversa pôs na mesa enquanto isso continua.
    if (atual.current.mesa === mesa) por(antes);
    // O servidor pode ter gravado sem conseguir responder, ou outra pessoa mudou: a mesa recomeça do que está lá.
    await cliente.invalidateQueries({ queryKey: [CHAVE_DO_STUDIO] });
    return feito.mensagem ?? null;
  }), [aceitar, lembrar, naVez, guardarAgora, por, cliente]);
  const mudar = useCallback((/** @type {"modulo"|"aplicativo"} */ tipo, /** @type {any[]} */ alteracoes) => mudarJuntos([[tipo, alteracoes]]), [mudarJuntos]);

  const andarNoHistorico = historico.andar;
  /**
   * Desfaz ou refaz uma mudança desta visita. A que ainda não foi guardada volta só aqui; a guardada troca o rascunho no
   * servidor, com a versão que se viu: se outra pessoa mudou, ele recusa. @param {"desfazer"|"refazer"} sentido @returns {Promise<string|null>} o que impediu
   */
  const andar = useCallback((sentido) => {
    const nesta = visita.current;
    return naVez(() => (visita.current !== nesta ? Promise.resolve(null) : andarNoHistorico(sentido, documentosDa(atual.current.mesa), async (para, p) => {
      if (p.de === geracao.current) { por(sentido === "desfazer" ? p.volta : p.vai); return para; }
      const { mesa, base } = atual.current;
      if (conversaRef.current.paraGuardar(mesa).length) return t("studio.guardeOuDescarteAntes", "Há mudanças que ainda não foram guardadas. Salve ou descarte antes.");
      const codigo = novoIdDoAparelho();
      let { pecas } = mesa;
      try {
        for (const x of mesa.pecas) {
          if (iguais(x.documento, para[x.chave])) continue;
          const d = await trocarRascunho({ operacao: `${codigo}.${x.chave}`, empresaId, id: String(x.id), versao: Number(x.versao), documento: para[x.chave] });
          pecas = pecas.map((y) => (y === x ? { ...y, versao: d.versao, documento: d.rascunho } : y));
        }
        const nova = conversaRef.current.abrir(pecas.map((x) => ({ chave: x.chave, id: String(x.id), versao: Number(x.versao), documento: x.documento, publicados: mesa.publicados[x.chave] })));
        if (visita.current === nesta) { geracao.current += 1; por({ mesa: nova, base, cartao: false }); }
        return documentosDa(nova);
      } catch (e) {
        return fraseDaRecusa(e, t("studio.naoDeuParaGuardar", "Não deu para guardar agora. Confira a internet e tente de novo."));
      } finally {
        await Promise.all([[CHAVE_DO_STUDIO], [CHAVE_DO_USO], ...CHAVES_DOS_MONTADORES].map((queryKey) => cliente.invalidateQueries({ queryKey })));
      }
    })));
  }, [naVez, andarNoHistorico, por, empresaId, cliente]);

  /** Começa algo novo: em branco, de um modelo, ou o aplicativo do módulo que está aberto. @param {(c: typeof conversa, mesa: Mesa) => Mesa} fazer @param {boolean} [copia] */
  const comecar = useCallback((fazer, copia = false) => { setCopiado(copia); aceitar(fazer(conversaRef.current, atual.current.mesa)); }, [aceitar]);

  /**
   * Publica o que está guardado agora no servidor; se há proposta, ela é guardada antes. @param {"teste"|"todos"} para
   * @returns {Promise<{ ok: boolean, numero?: number|null, mudou?: boolean, modulo?: string, emTeste?: boolean, saiu?: boolean, motivo?: string, mensagem?: string }>} `numero` nulo = nada mudou;
   *   `emTeste`: há uma versão do `modulo` só para testar; `saiu`: a pessoa já não está aqui
   */
  const publicar = useCallback(async (/** @type {"teste"|"todos"} */ para) => /** @type {Promise<{ ok: boolean, numero?: number|null, mudou?: boolean, modulo?: string, emTeste?: boolean, saiu?: boolean, motivo?: string, mensagem?: string }>} */ (naVez(async () => {
    let id = linhaRef.current?.id ?? nascido.current ?? undefined;
    const nesta = visita.current;
    if (conversaRef.current.paraGuardar(atual.current.mesa).length) {
      const g = await guardarAgora();
      if (!g.lancado) return { ok: false, motivo: "recusado", mensagem: g.mensagem ?? "" };
      id = g.id;
    }
    try {
      const esta = (await listarDoStudio()).linhas.find((l) => l.id === id);
      if (!esta) return { ok: false, motivo: "recusado", mensagem: t("studio.naoAcheiOModulo", "Não achei este módulo. Volte para a lista e abra de novo.") };
      const agora = await abrirConjunto(esta);
      if (para === "todos" && faltaTestar(agora)) return { ok: false, motivo: "falta_testar", mensagem: t("studio.testeAntes", "As mudanças ainda não foram conferidas. Toque em Usar agora de novo.") };
      const feito = await publicarConjunto(agora, para, empresaId);
      const m = agora.pecas.find((p) => p.chave === "modulo")?.definicao;
      return { ok: true, saiu: visita.current !== nesta, ...feito, ...(m ? { modulo: String(m.id), emTeste: feito.numero !== null || m.versao_teste !== m.versao_real } : {}) };
    } catch (e) {
      return { ok: false, motivo: "recusado", mensagem: fraseDaRecusa(e, t("studio.naoDeuParaPublicar", "Não deu para pôr em uso agora. Confira a internet e tente de novo.")) };
    } finally {
      await Promise.all([[CHAVE_DO_STUDIO], [CHAVE_DO_USO], ...CHAVES_DOS_MONTADORES].map((queryKey) => cliente.invalidateQueries({ queryKey })));
    }
  })), [naVez, guardarAgora, empresaId, cliente]);

  const modulo = daMesa(estado.mesa, "modulo");
  return {
    carregando: Boolean(linha) && aberto.isPending, erro: aberto.data ? null : aberto.error, tentarDeNovo: aberto.refetch, conjunto,
    modulo, aplicativo: daMesa(estado.mesa, "aplicativo"), base: estado.base, hoje, modulos: mapa, aba: aba?.id ?? null, irParaAba,
    novos: modulo ? camposNovosDesde(modulo, estado.base).map((c) => c.id) : [],
    /** Em que outros módulos o servidor já deixa um lançamento pronto; fora daí, é só simulado. */
    efeitosLigados: /** @type {string[]} */ (gravado?.pecas.find((p) => p.chave === "modulo")?.efeitos_ligados ?? []),
    /** Proposta de algo que ainda não existe no servidor. */
    nasce: estado.mesa.pecas.length > 0 && estado.mesa.pecas.every((p) => p.id === undefined),
    /** Sair daqui perde trabalho: um pronto que só foi escolhido, sem nada mudado, não é trabalho. */
    perde: pendentes.length > 0 && !(!estado.cartao && !copiado && !guardando && estado.mesa.pecas.every((p) => p.id === undefined)),
    /** Há mudança por guardar, e se a conversa já mostra o cartão dela. */
    pendente: pendentes.length > 0, comCartao: estado.cartao, guardando, dizer, mudar, mudarJuntos, guardar, publicar, comecar, andar, temPasso: historico.tem, pecas: estado.mesa.pecas,
    descartar: () => { visita.current += 1; nascido.current = null; esquecer(); if (!linha) setAba(null); recomecar(gravado); if (linha) void aberto.refetch(); },
    /** O que a última fala deixou na mesa, sem esperar a tela redesenhar. */
    agora: () => ({ modulo: daMesa(atual.current.mesa, "modulo"), aplicativo: daMesa(atual.current.mesa, "aplicativo"), base: atual.current.base, temAlgo: atual.current.mesa.pecas.length > 0 }),
  };
}
/** @typedef {ReturnType<typeof useMesaDoStudio>} MesaDoStudio */
