import React, { useEffect, useRef, useState } from "react";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import MobileSheet, { useCelular } from "@/components/common/MobileSheet";
import { useListaDoSistema } from "@/lib/nativo/listaDoSistema";
import { listaDoSistemaDisponivel } from "@/lib/nativo/abasNativasIos";
import { menuDoSistemaLigado } from "@/lib/nativo/menuDoSistema";
import B1MenuDeEscolha, { abrirMenuDeEscolhaNoSistema, textoDeLinha } from "@/components/cadastro/base1/B1MenuDeEscolha";

import { achaNaPesquisa } from "@/lib/base1/pesquisaDoModelo";
import { ACOES_DO_MODELO, VAZIO_DO_MODELO } from "@/lib/base1/modeloMobile";
import { useLinhaDoModelo } from "@/lib/base1/contextoDaLinha";
import { numeroNaTela } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";
// R17: os ícones vêm da biblioteca única.
const Check = ICONE_DO_CONTROLE.marcado.web;
const Search = ICONE_DA_ACAO.buscar.web;
const X = ICONE_DA_ACAO.fechar.web;
const Plus = ICONE_DA_ACAO.novo.web;

/** Teto de opções desenhadas de uma vez (cadastros podem ter milhares). */
const LIMITE = 100;

/**
 * MODELO DE LINHAS DO MOTOR BASE1 — a ESCOLHA do sistema inteiro (menu + lista com pesquisa).
 *
 * É a peça ÚNICA de escolha: toda tela que deixa escolher uma opção (cadastro, lançamento, manejo, filtro) abre por
 * aqui, para o menu, a pesquisa e a lista serem os mesmos em todo lugar. A tela de referência é "Adicionar máquina".
 *
 * Celular: abre o MENU colado no campo (✓ na escolhida, "Pesquisar" em cima). "Pesquisar" troca o menu pela LISTA em
 * folha, que sobe até o meio da tela: pesquisa em cápsula, cartão com as opções (nome e detalhe) e ✓ na escolhida.
 * App do iPhone: menu e lista do sistema (R16); a página só desenha os dela quando o sistema não abre.
 * Computador, ou `direto="lista"`: abre direto a lista.
 *
 * Pesquisa no servidor: passe `onBusca` (a peça avisa o texto e mostra as `opcoes` que vierem, sem filtrar aqui).
 *
 * `acao` (ex.: "Novo"): um "+" na linha de pesquisa, que recebe o texto pesquisado.
 *
 * LIMPAR: o campo OPCIONAL que já tem valor limpa por aqui (não existe ✕ na linha). Passe `aoLimpar`; a peça põe
 * "Limpar seleção" (`textoLimpar` troca o texto, ex.: "Sem pasto") como primeira opção do menu e da lista, no menu e
 * na lista do sistema também. Campo obrigatório não oferece (a linha avisa pelo `ContextoDaLinha`; a tela que abre a
 * escolha fora da linha passa `obrigatorio`).
 *
 * @typedef {{ id: string, rotulo: string, detalhe?: string|null, alerta?: boolean, desativada?: boolean, busca?: string }} OpcaoDeEscolha
 * @param {{ aberto: boolean, onFechar: () => void, ancora: () => (HTMLElement|null), titulo: string, valor: string|null,
 *   opcoes: OpcaoDeEscolha[], onEscolher: (id: string) => void, semPesquisa?: boolean, textoVazio?: string,
 *   testId?: string, direto?: "menu"|"lista", onBusca?: (texto: string) => void, carregando?: boolean,
 *   rodape?: import('react').ReactNode, acao?: { rotulo: string, onAcao: (termo: string) => void },
 *   aoLimpar?: (() => void)|null, textoLimpar?: string, obrigatorio?: boolean }} props
 */
export default function B1Escolha({ aberto, onFechar, ancora, titulo, valor, opcoes, onEscolher, semPesquisa = false, textoVazio = t("common.nadaParaEscolher", "Nada para escolher"), testId, direto = "menu", onBusca, carregando = false, rodape = null, acao = undefined, aoLimpar = null, textoLimpar = ACOES_DO_MODELO.limpar, obrigatorio = undefined }) {
  const celular = useCelular();
  // Limpar: só o campo opcional (o que a linha diz, ou o que a tela passar) e só quando há o que limpar.
  const daLinha = useLinhaDoModelo();
  const limpar = aoLimpar && !(obrigatorio ?? daLinha.obrigatorio) && valor !== null && valor !== undefined && valor !== "" ? textoLimpar : null;
  const [etapa, setEtapa] = useState(/** @type {"fechada"|"menu"|"lista"} */ ("fechada"));
  const [busca, setBusca] = useState("");
  // A lista aberta pelo "Pesquisar" do menu tem que trazer a pesquisa (no menu e na lista do sistema também).
  const [pelaPesquisa, setPelaPesquisa] = useState(false);
  const comPesquisa = !semPesquisa && (opcoes.length > 1 || Boolean(onBusca) || Boolean(acao));
  const vivo = useRef(0);

  const fechar = () => {
    setEtapa("fechada");
    onFechar();
  };
  const escolher = (/** @type {string} */ id) => {
    onEscolher(id);
    fechar();
  };
  const limparEscolha = () => {
    aoLimpar?.();
    fechar();
  };
  const abrirLista = (pesquisando = false) => {
    setBusca("");
    onBusca?.("");
    setPelaPesquisa(pesquisando);
    setEtapa("lista");
  };

  // Abrir: computador (ou `direto="lista"`) vai à lista; celular tenta o menu do sistema e, sem ele, o da página.
  // R16: no aparelho vale o componente do sistema que existir. O app do iPhone que ainda não traz o menu do sistema,
  // mas traz a lista do sistema (build antigo), abre direto a lista do sistema, nunca o menu desenhado pela página.
  // Sem menu do sistema, a página abre o dela na hora (sem esperar resposta de ninguém).
  const semMenuDoSistema = () => (listaDoSistemaDisponivel() ? abrirLista() : setEtapa("menu"));
  useEffect(() => {
    if (!aberto) {
      setEtapa("fechada");
      return undefined;
    }
    const vez = ++vivo.current;
    if (!celular || direto === "lista") {
      abrirLista();
      return undefined;
    }
    if (!menuDoSistemaLigado()) {
      semMenuDoSistema();
      return undefined;
    }
    (async () => {
      const doSistema = await abrirMenuDeEscolhaNoSistema(ancora(), { titulo, opcoes: opcoes.filter((o) => !o.desativada), valor, comPesquisa, limpar });
      if (vez !== vivo.current) return;
      if (!doSistema) return semMenuDoSistema();
      if ("id" in doSistema) return escolher(doSistema.id);
      if ("limpar" in doSistema) return limparEscolha();
      if ("pesquisar" in doSistema) return abrirLista(true);
      return fechar();
    })();
    return undefined;
  }, [aberto]);

  // A lista do sistema (app do iPhone): só na etapa da lista.
  const listaNoSistema = useListaDoSistema({
    aberta: celular && aberto && etapa === "lista" && !onBusca,
    titulo,
    ...(pelaPesquisa ? { pesquisa: true } : {}),
    opcoes: opcoes.map((o) => ({ id: o.id, rotulo: o.rotulo, detalhe: o.detalhe || null, busca: o.busca, desativada: o.desativada })),
    marcados: valor ? [valor] : [],
    dica: t("common.pesquisar2", "Pesquisar"),
    vazio: textoVazio,
    acao: acao?.rotulo,
    aoAcao: acao ? (/** @type {string} */ t) => { acao.onAcao(t); fechar(); } : undefined,
    ...(limpar ? { limpar } : {}),
    aoLimpar: () => aoLimpar?.(),
    aoEscolher: escolher,
    aoFechar: fechar,
  });

  // A pesquisa não liga para acento nem para maiúscula ("racao" acha "Ração").
  const termo = busca.trim();
  const achadas = onBusca ? opcoes : opcoes.filter((o) => achaNaPesquisa(`${o.rotulo} ${o.detalhe || ""} ${o.busca || ""}`, termo));
  const lista = achadas.slice(0, LIMITE);

  return (
    <>
      <B1MenuDeEscolha aberto={aberto && etapa === "menu"} ancora={ancora} rotulo={titulo} valor={valor} opcoes={opcoes} comPesquisa={comPesquisa} onEscolher={escolher} onPesquisar={() => abrirLista(true)} onFechar={fechar} textoVazio={textoVazio} testId={testId} limpar={limpar} onLimpar={limparEscolha} />
      {aberto && etapa === "lista" && !listaNoSistema ? (
        <MobileSheet open onClose={fechar} label={titulo} title={titulo}>
          <div className="b1l-folha" data-no-sheet-drag>
            {semPesquisa ? null : (
              <label className="b1l-busca">
                <Search size={17} aria-hidden />
                <input
                  value={busca}
                  onChange={(e) => {
                    setBusca(e.target.value);
                    onBusca?.(e.target.value);
                  }}
                  placeholder={t("common.pesquisar2", "Pesquisar")}
                  aria-label={t("common.pesquisar3", "Pesquisar {{titulo}}", { titulo: titulo.toLowerCase() })}
                  data-testid={testId ? `${testId}-busca-lista` : undefined}
                />
                {busca ? (
                  <button
                    type="button"
                    data-limpar="pesquisa" aria-label={t("common.limparPesquisa", "Limpar pesquisa")}
                    onClick={() => {
                      setBusca("");
                      onBusca?.("");
                    }}
                  >
                    <X size={14} />
                  </button>
                ) : null}
                {acao ? (
                  <button
                    type="button"
                    className="b1l-busca__novo"
                    aria-label={acao.rotulo}
                    title={acao.rotulo}
                    onClick={() => {
                      acao.onAcao(busca);
                      fechar();
                    }}
                  >
                    <Plus size={20} aria-hidden />
                  </button>
                ) : null}
              </label>
            )}
            {lista.length || (limpar && !termo) ? (
              <div className="b1l-grupo" role="listbox" aria-label={titulo} data-testid={testId ? `${testId}-lista` : undefined}>
                {limpar && !termo ? <B1OpcaoDeLimpar rotulo={limpar} onClick={limparEscolha} testId={testId ? `${testId}-limpar` : undefined} /> : null}
                {lista.map((o) => (
                  <button key={o.id} type="button" role="option" aria-selected={o.id === valor} disabled={o.desativada} className="b1l b1l--opcao" onClick={() => escolher(o.id)}>
                    <span className="b1l__txt">
                      <span className="b1l__rot">{textoDeLinha(o.rotulo)}</span>
                      {o.detalhe ? <span className={`b1l__det${o.alerta ? " is-alerta" : ""}`}>{o.detalhe}</span> : null}
                    </span>
                    {o.id === valor ? <Check size={20} strokeWidth={2.5} className="b1l__check" aria-hidden /> : null}
                  </button>
                ))}
              </div>
            ) : (
              <div className="b1l-vazio">{carregando ? t("common.carregando", "Carregando…") : termo ? VAZIO_DO_MODELO.nadaAchado : textoVazio}</div>
            )}
            {achadas.length > LIMITE ? <div className="b1l-nota">{tn("common.mostrandoDeRefineAPesquisa", "Mostrando {{LIMITE}} de {{nAchadas}} · refine a pesquisa", { LIMITE, nAchadas: numeroNaTela(achadas.length) })}</div> : null}
            {rodape}
          </div>
        </MobileSheet>
      ) : null}
    </>
  );
}

/* ── As peças da LISTA do modelo, para as listas com regra própria (marcar várias, filtro de setor) ──────────────
   Quem não cabe no `B1Escolha` (escolha única) monta a folha com estas peças, para a pesquisa, o cartão e as linhas
   serem os mesmos da referência. */

/** O corpo da folha da lista. @param {{ children: import('react').ReactNode }} props */
export function B1FolhaDeLista({ children }) {
  return (
    <div className="b1l-folha" data-no-sheet-drag>
      {children}
    </div>
  );
}

/** A pesquisa em cápsula. @param {{ valor: string, onMudar: (t: string) => void, rotulo: string, testId?: string }} props */
export function B1BuscaDaLista({ valor, onMudar, rotulo, testId }) {
  return (
    <label className="b1l-busca">
      <Search size={17} aria-hidden />
      <input value={valor} onChange={(e) => onMudar(e.target.value)} placeholder={t("common.pesquisar2", "Pesquisar")} aria-label={t("common.pesquisar", "Pesquisar {{rotulo}}", { rotulo: rotulo.toLowerCase() })} data-testid={testId} />
      {valor ? (
        <button type="button" data-limpar="pesquisa" aria-label={t("common.limparPesquisa", "Limpar pesquisa")} onClick={() => onMudar("")}>
          <X size={14} />
        </button>
      ) : null}
    </label>
  );
}

/**
 * O cartão com as opções. `varias`: dá para marcar mais de uma.
 * @param {{ rotulo: string, varias?: boolean, vazio?: string, testId?: string, children: import('react').ReactNode }} props
 */
export function B1OpcoesDaLista({ rotulo, varias = false, vazio = t("common.nadaParaEscolher", "Nada para escolher"), testId, children }) {
  const tem = React.Children.toArray(children).length > 0;
  if (!tem) return <div className="b1l-vazio">{vazio}</div>;
  return (
    <div className="b1l-grupo" role="listbox" aria-multiselectable={varias || undefined} aria-label={rotulo} data-testid={testId}>
      {children}
    </div>
  );
}

/**
 * A primeira linha da lista do campo opcional que já tem valor: limpa a escolha (texto azul, de ação).
 * @param {{ rotulo?: string, onClick: () => void, testId?: string }} props
 */
export function B1OpcaoDeLimpar({ rotulo = ACOES_DO_MODELO.limpar, onClick, testId }) {
  return (
    <button type="button" role="option" aria-selected={false} className="b1l b1l--opcao b1l--limpar" onClick={onClick} data-testid={testId}>
      <span className="b1l__txt">
        <span className="b1l__rot">{rotulo}</span>
      </span>
    </button>
  );
}

/**
 * Uma opção: nome, detalhe embaixo e o ✓ verde à direita quando marcada.
 * @param {{ rotulo: string, detalhe?: string|null, marcada?: boolean, desativada?: boolean, alerta?: boolean,
 *   onClick: () => void, testId?: string, semAjuste?: boolean, caixa?: boolean }} props
 * `caixa`: lista de marcar várias — no lugar do ✓, a caixa quadrada à direita (verde quando marcada).
 */
export function B1OpcaoDaLista({ rotulo, detalhe = null, marcada = false, desativada = false, alerta = false, onClick, testId, semAjuste = false, caixa = false }) {
  return (
    <button type="button" role="option" aria-selected={marcada} aria-disabled={desativada || undefined} className={`b1l b1l--opcao${desativada ? " is-desativada" : ""}`} onClick={desativada ? undefined : onClick} data-testid={testId}>
      <span className="b1l__txt">
        <span className="b1l__rot">{semAjuste ? rotulo : textoDeLinha(rotulo)}</span>
        {detalhe ? <span className={`b1l__det${alerta ? " is-alerta" : ""}`}>{detalhe}</span> : null}
      </span>
      {caixa ? (
        <span className={`b1l__caixa${marcada ? " is-on" : ""}`} aria-hidden>
          {marcada ? <Check size={15} strokeWidth={3} /> : null}
        </span>
      ) : marcada ? (
        <Check size={20} strokeWidth={2.5} className="b1l__check" aria-hidden />
      ) : null}
    </button>
  );
}
