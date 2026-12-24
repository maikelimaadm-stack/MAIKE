import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { abrirRelatorio, fraseDaRecusa, guardarParaMim, lerMontador, publicarRelatorio } from "@/services/makRelatoriosService";
import { acertarGrafico, acertarLados, comDataEscrita, fonteDo, levarDestaques } from "@/domain/makRelatorios/editor";
import { frase } from "@/domain/makStudio/documento";
import { useRascunho } from "@/components/makStudio/useRascunho";
import { CHAVE_DOS_RELATORIOS, CHAVES_DOS_MONTADORES } from "@/domain/makStudio/chaves";
import { t } from "@/lib/i18n";
import { aplicarNoRelatorio, conferirRelatorio } from "../../../compartilhado/plataforma/relatorios/index.js";

export { CHAVE_DOS_RELATORIOS };
export const semInternet = () => t("automation.confiraAInternet", "Confira a internet e tente de novo.");

/** Um relatório mudou: também para as automações, que olham o que virou indicador. @param {import("@tanstack/react-query").QueryClient} cliente */
export const avisarQueMudou = (cliente) => Promise.all([[CHAVE_DOS_RELATORIOS], ...CHAVES_DOS_MONTADORES].map((queryKey) => cliente.invalidateQueries({ queryKey })));

/** O que dá para citar e o que ela pode: muda pouco, e serve à lista e ao editor. */
export const useMontadorDoRelatorio = () => useQuery({ queryKey: [CHAVE_DOS_RELATORIOS, "montador"], queryFn: lerMontador, staleTime: 5 * 60 * 1000 });

/**
 * D-PROD-738 — a mesa do relatório aberto: o rascunho na tela, conferido a cada toque com as regras do servidor. Nada é gravado
 * sem Guardar ou Publicar.
 * @param {{ chave: string|null, novo: any, empresaId: string, aoGuardar: (chave: string) => void }} o `novo`: o documento de onde começa o que ainda não existe
 */
export function useMesaDoRelatorio({ chave, novo, empresaId, aoGuardar }) {
  const cliente = useQueryClient();
  const montador = useMontadorDoRelatorio();
  const aberto = useQuery({ queryKey: [CHAVE_DOS_RELATORIOS, "aberto", chave], queryFn: () => abrirRelatorio(/** @type {string} */ (chave)), enabled: Boolean(chave), refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false });
  const gravado = chave ? aberto.data ?? null : null;
  const [ocupada, setOcupada] = useState(/** @type {null|"guardar"|"publicar"} */ (null));
  /** Enquanto grava, o rascunho não muda: o que fosse mexido agora se perderia quando a resposta chegasse. */
  const gravando = Boolean(ocupada);
  const travado = useRef(false);
  travado.current = gravando;
  const rascunho = useRascunho({ inicial: chave ? null : novo, guardado: gravado, documentoDe: (g) => g.documento, gravando });
  const { doc, atual, base, por, assumir, comOperacao } = rascunho;

  const existe = montador.data?.existe ?? null;
  const oQueExiste = useRef(existe);
  oQueExiste.current = existe;
  const problemas = useMemo(() => (doc && existe ? conferirRelatorio(doc, { existe, daTela: true }).problemas.map((p) => ({ ...p, mensagem: frase(p.mensagem) })) : []), [doc, existe]);
  const pendente = Boolean(doc) && (chave ? Boolean(base) && !rascunho.semMudanca : true);

  /** Muda o rascunho da tela pela lista fechada de alterações. @param {any[]} alteracoes */
  const mudar = useCallback((alteracoes) => {
    if (!alteracoes.length || travado.current) return;
    const r = /** @type {any} */ (aplicarNoRelatorio(atual.current, alteracoes));
    if (!r.ok) return;
    const lados = acertarLados(atual.current, r.definicao, oQueExiste.current);
    const nova = lados.length ? /** @type {any} */ (aplicarNoRelatorio(r.definicao, lados)).definicao : r.definicao;
    if (lados.length) toast.info(t("reports.ladosSeparados", "Agora há dois lados, como a pagar e a receber. Eles não se somam, e ficaram separados."));
    const { alteracoes: cores, saiu } = levarDestaques(atual.current, nova, oQueExiste.current);
    if (saiu.length) toast.info(t("reports.coresSairam", "O número mudou, e as cores saíram: {{nomes}}.", { nomes: saiu.join(", ") }));
    const acerto = [...cores, ...acertarGrafico(nova, oQueExiste.current)];
    por(comDataEscrita(acerto.length ? /** @type {any} */ (aplicarNoRelatorio(nova, acerto)).definicao : nova, oQueExiste.current));
  }, [atual, por]);

  /** @param {"guardar"|"publicar"} oque @param {(criou: (chave: string) => void) => Promise<string>} fazer @returns {Promise<{ ok: boolean, mensagem?: string }>} */
  const gravar = async (oque, fazer) => {
    setOcupada(oque);
    let qual = chave;
    let deu = false;
    try {
      qual = await fazer((c) => { qual = c; });
      deu = true;
      return { ok: true };
    } catch (e) {
      return { ok: false, mensagem: fraseDaRecusa(e, semInternet()) };
    } finally {
      await avisarQueMudou(cliente);
      // Guardou o que está na tela: o que o servidor devolve é o mesmo relatório, com o nome já aparado.
      const novo = deu && qual === chave ? cliente.getQueryData([CHAVE_DOS_RELATORIOS, "aberto", chave]) : null;
      if (novo && novo !== base) assumir(novo);
      setOcupada(null);
      if (qual && qual !== chave) aoGuardar(qual);
    }
  };

  return {
    chave, empresaId, doc, existe, problemas, gravado: base, pendente, mudouPorFora: rascunho.mudouPorFora, ocupada, gravando, pode: montador.data?.pode ?? { ver: false, montar: false, publicar: false },
    campos: doc && existe ? fonteDo(doc, existe)?.campos ?? [] : [],
    carregando: montador.isPending || (Boolean(chave) && (aberto.isPending || !doc)), erro: montador.error ?? (aberto.data ? null : aberto.error),
    tentarDeNovo: () => { void montador.refetch(); if (chave) void aberto.refetch(); },
    mudar,
    guardar: () => gravar("guardar", () => comOperacao("meu", (p) => guardarParaMim({ ...p, empresaId, chave }))),
    /** @param {string|null} [noLugarDe] */
    publicar: (noLugarDe = null) => gravar("publicar", (aoCriar) => comOperacao(noLugarDe ? "troca" : "todos", (p) => publicarRelatorio({ ...p, empresaId, aberto: base, pendente, aoCriar, noLugarDe }))),
    descartar: rascunho.descartar, manter: rascunho.manter,
  };
}
/** @typedef {ReturnType<typeof useMesaDoRelatorio>} MesaDoRelatorio */
