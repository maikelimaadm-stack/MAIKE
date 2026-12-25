import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from "react";
import { useCelular } from "@/components/common/MobileSheet";
import CampoDoModulo from "./CampoDoModulo";
import { useCamposEmUso } from "./CamposEmUso";
import { colunaDaTabela, valorDaCelula } from "./TabelaDoModulo";
import { avisoDosQueSairam, fraseDaFalha } from "@/domain/makStudio/frasesDoUso";
import { ehDinheiro, valorNoRegistro } from "@/domain/makStudio/usoNaTela";
import { useQuemUsa } from "@/hooks/useQuemUsa";
import { cn } from "@/lib/utils";
import { usoDoStudio } from "@/services/usoDoStudioService";
import { podeVerCampo } from "../../../compartilhado/makStudio/acesso.js";
import { camposVivos } from "../../../compartilhado/makStudio/definicao.js";
import { moduloDaExtensao } from "../../../compartilhado/makStudio/extensao.js";
import { CONTROLES, entradaInicial, formularioDoRegistro, soOQueExiste } from "../../../compartilhado/makStudio/tela.js";
import { campoAutomatico, tipoDe, vazio } from "../../../compartilhado/makStudio/tipos.js";

/** A coluna de um campo criado nunca se confunde com uma da tela. */
const COLUNA = "extra_";
/** Quantas colunas criadas já aparecem; as outras ficam em Configurar colunas. */
const A_VISTA = 8;
/** O que se entende numa linha do celular sem o nome do campo do lado. */
const NA_LINHA = ["texto", "escolha", "varias_escolhas", "cadastro", "numero"];
const SEM_ACOES = /** @type {string[]} */ ([]);
const SEM_FOTOS = /** @type {any} */ (new Map());
const nada = () => {};
const controleDe = (/** @type {any} */ c) => CONTROLES[/** @type {keyof typeof CONTROLES} */ (tipoDe(c.tipo)?.base)];

/**
 * Tudo o que uma tela de cadastro precisa dos campos criados: as colunas, o texto de cada uma, a linha do celular e o bloco da ficha.
 * @param {import("@/services/usoDoStudioService").Disponivel} extensao
 */
export const prepararMaisCampos = (extensao) => {
  const def = moduloDaExtensao(extensao.documento);
  const campos = camposVivos(def).filter((c) => c.oculto !== true && c.visivel !== false && podeVerCampo(c, extensao.grupos ?? null));
  const porColuna = new Map(campos.map((c) => [COLUNA + c.id, c]));
  const valor = (/** @type {any} */ item, /** @type {string} */ id) => { const c = porColuna.get(id); return c ? valorNoRegistro(c, item?.extras?.[c.id]) : ""; };
  return {
    extensao, def, modulo: { ...extensao, documento: def },
    colunas: campos.map((c, i) => {
      const controle = controleDe(c);
      return {
        ...colunaDaTabela({ id: COLUNA + c.id, rotulo: c.rotulo, controle }), default: i < A_VISTA && controle !== "texto_longo", aMais: true,
        ...(["escolha", "sim_nao"].includes(controle) ? { filtroRapido: true } : {}),
      };
    }),
    temColuna: (/** @type {string} */ id) => porColuna.has(id),
    valor,
    /** O que a tabela mostra: a opção com cor vira selo. @param {any} item @param {string} id @returns {React.ReactNode} */
    celula: (item, id) => { const c = porColuna.get(id); return c ? valorDaCelula(c, item?.extras?.[c.id]) : ""; },
    /** Número e data se ordenam pelo valor, não pelo texto. @param {any} a @param {any} b @param {string} id @returns {number|null} */
    comparar: (a, b, id) => {
      const c = porColuna.get(id);
      const controle = c && controleDe(c);
      const [x, y] = c ? [a.extras?.[c.id], b.extras?.[c.id]] : [];
      if (controle === "numero") return Number(x ?? -Infinity) - Number(y ?? -Infinity) || 0;
      if (controle === "data" || controle === "data_hora" || controle === "hora") return String(x ?? "").localeCompare(String(y ?? ""));
      return null;
    },
    /** O que entra na segunda linha do celular. @param {any} item @returns {string[]} */
    naLinha: (item) => campos.filter((c) => NA_LINHA.includes(controleDe(c)) && !ehDinheiro(c)).map((c) => valorNoRegistro(c, item?.extras?.[c.id], { comUnidade: true })).filter(Boolean).slice(0, 3),
    /** Nome e texto do que está preenchido, para a ficha impressa. @param {any} item */
    preenchidos: (item) => campos.map((c) => ({ id: String(c.id), rotulo: String(c.rotulo), texto: valorNoRegistro(c, item?.extras?.[c.id]) })).filter((x) => x.texto),
    Bloco: BlocoMaisCampos,
  };
};
/** @typedef {ReturnType<typeof prepararMaisCampos>} MaisCamposDoCadastro */
/** @typedef {{ conferir: () => { extras?: Record<string, any>, extras_versao?: number }|null }} ControleDoBloco `conferir`: o que vai no envio (vazio = nada mudou); `null` = há o que corrigir, e já ficou vermelho */

/**
 * Os campos criados dentro da ficha do cadastro, com as contas, as condições e as recusas de um módulo. Só vai no envio o que
 * a pessoa mexeu: assim duas pessoas que mudam campos diferentes não apagam uma à outra.
 */
const BlocoMaisCampos = forwardRef(
  /** @param {{ mais: MaisCamposDoCadastro, registro: any|null, editando: boolean, className?: string, solto?: boolean, rascunho?: { current: Record<string, any>|null } }} props `rascunho`: guarda o que se digitou na tela que troca de lugar com outra e volta; `solto`: dentro do cartão de um lançamento; no celular os campos viram linhas do próprio cartão, sem caixa em volta @param {React.ForwardedRef<ControleDoBloco>} ref */
  function BlocoMaisCampos({ mais, registro, editando, className = undefined, solto = false, rascunho = undefined }, ref) {
    const { extensao, def, modulo } = mais;
    const quem = useQuemUsa();
    const celular = useCelular();
    const existe = Boolean(registro?.id);
    const [digitado, setDigitado] = useState(/** @type {Record<string, any>} */ (rascunho?.current ?? {}));
    useEffect(() => { if (rascunho) rascunho.current = digitado; }, [rascunho, digitado]);
    const [tentou, setTentou] = useState(false);
    // Salvou ou cancelou: vale o que está no cadastro.
    useEffect(() => { if (!editando) { setDigitado({}); setTentou(false); } }, [editando]);

    const contexto = useMemo(() => ({ hoje: quem.hoje, fuso: quem.fuso, agora: new Date().toISOString(), usuario: quem.usuario, grupos: extensao.grupos ?? null }), [quem, extensao]);
    const guardado = useMemo(() => (existe ? { valores: registro?.extras ?? {}, situacao: "aberto" } : null), [existe, registro?.extras]);
    // Um cadastro novo pode nascer de uma cópia: o que ela traz já entra, menos o que o sistema calcula.
    const inicial = useMemo(() => {
      const copia = Object.fromEntries(Object.entries(registro?.extras ?? {}).filter(([id]) => def.campos.some((/** @type {any} */ c) => c.id === id && c.aposentado !== true && !campoAutomatico(c))));
      return existe ? {} : { ...entradaInicial(def, contexto), ...copia };
    }, [existe, registro?.extras, def, contexto]);
    // Publicados de novo com a ficha aberta, os campos que saíram não vão no envio: ele seria recusado inteiro.
    const { entrada, sairam } = useMemo(() => soOQueExiste(def, editando ? { ...inicial, ...digitado } : existe ? {} : inicial), [def, editando, existe, inicial, digitado]);
    const tela = useMemo(
      () => formularioDoRegistro(def, { registro: guardado, entrada, contexto, acoes: editando ? extensao.acoes : SEM_ACOES, mostrar_erros: tentou, frase: (f) => fraseDaFalha(def, f) }),
      [def, guardado, entrada, contexto, editando, extensao, tentou],
    );
    const uso = useMemo(() => ({ modulo, quem, registroId: null, valores: tela.valores, novas: SEM_FOTOS, aoIncluirFoto: nada }), [modulo, quem, tela.valores]);
    const emUso = useCamposEmUso(uso);
    const por = (/** @type {any} */ campo, /** @type {any} */ valor) => setDigitado((d) => ({
      ...d, ...(campo.controle === "cadastro" && !campo.multiplo ? usoDoStudio.escolher(modulo, campo.id, valor, tela.valores).entrada : { [campo.id]: valor }),
    }));

    useImperativeHandle(ref, () => ({
      conferir: () => {
        if (!tela.pronto) { setTentou(true); return null; }
        const extras = Object.fromEntries(Object.entries(entrada).filter(([, v]) => existe || !vazio(v)));
        return Object.keys(extras).length ? { extras, extras_versao: extensao.versao } : {};
      },
    }), [tela.pronto, entrada, existe, extensao.versao]);

    const doQueSaiu = avisoDosQueSairam(sairam);
    return (
      <div className={solto && celular ? "contents" : cn("mg-b1-form-grid w-full min-h-0", solto && "col-span-12", className)} data-testid="mais-campos">
        {tela.secoes.flatMap((/** @type {any} */ s) => s.grupos.flat()).map((/** @type {any} */ c) => <CampoDoModulo key={c.id} campo={c} emUso={emUso} onChange={(v) => por(c, v)} />)}
        {doQueSaiu ? <p className="col-span-12 mg-b1-field-msg" role="status">{doQueSaiu}</p> : null}
      </div>
    );
  },
);
