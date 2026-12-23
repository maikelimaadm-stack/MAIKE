/**
 * D-PROD-485 — no iPhone, a lista de opções é a do sistema.
 *
 * O seletor da página descreve a lista (título, opções, o que está marcado, se pesquisa, se marca vários) e o
 * aparelho desenha a folha, a pesquisa e a marca. A escolha volta para o mesmo código do seletor: quem grava
 * continua sendo a página. No site, no Android, num app instalado sem a lista e em qualquer falha, o seletor abre
 * a folha da página, como sempre.
 *
 * D-PROD-501 (troca a D-PROD-494) — toda lista abre PELA METADE e sobe inteira quando a pessoa puxa para cima.
 * A pesquisa só aparece em lista longa (mais de `LIMITE_SEM_PESQUISA` opções) ou que vem do servidor. A partir
 * do build seguinte ao 1.0 (19) o sistema abre sempre pela metade e sobe inteiro ao tocar na pesquisa; no app
 * já instalado, lista curta abre pela metade e lista com pesquisa ainda abre inteira.
 *
 * D-PROD-564 — o padrão do sistema nas linhas: `simbolo` (o símbolo do sistema à esquerda do nome) e `tipo: "chave"`
 * com `ligado` (a chave liga/desliga do sistema; cada troca chama `aoChavear` na hora, sem fechar a folha; numa lista
 * só de chaves a folha fecha no Concluir e não tem pesquisa). `pesquisa` força (true) ou tira (false) o campo de
 * pesquisa do sistema; sem ela vale a regra da lista longa (os seletores não a mandam: D-PROD-494). Só o app que anuncia o recurso `chave` desenha a chave
 * (`listaComChaveDisponivel`): quem a usa pergunta antes e, sem ela, fica com a chave da página.
 *
 * D-PROD-571 — cada abertura leva uma `sessao`: abrir, atualizar, fechar e os avisos do sistema vêm com ela, e o
 * sistema ignora comando (e a página ignora aviso) de uma abertura que já acabou.
 *
 * Este arquivo não pergunta pela plataforma: quem sabe se o app instalado traz a lista é `abasNativasIos.js`.
 */
import { isValidElement, useEffect, useRef, useState } from "react";
import { anotarEscolha } from "@/lib/app/camposMexidos";
import {
  abrirListaNativa,
  atualizarListaNativa,
  corDaAbaAtiva,
  coresDoSalvar,
  fecharListaNativa,
  listaComChaveDisponivel,
  listaDoSistemaDisponivel,
  novaSessaoNativa,
  ouvirListaNativa,
} from "./abasNativasIos.js";

export { listaComChaveDisponivel };

const calado = () => {};

/** Até este número de opções a lista do sistema não mostra pesquisa (D-PROD-501). */
export const LIMITE_SEM_PESQUISA = 7;

/**
 * @typedef {{ id: string, rotulo: string, detalhe?: string | null, desativada?: boolean, grupo?: string | null,
 *   busca?: string | null, simbolo?: string | null, tipo?: "chave" | null, ligado?: boolean }} OpcaoDoSistema
 *
 * @typedef {object} PedidoDeLista
 * @property {boolean} aberta o seletor está aberto no celular
 * @property {string} [titulo]
 * @property {OpcaoDoSistema[]} opcoes
 * @property {string[]} [marcados]
 * @property {boolean} [multipla] marca vários: cada toque chama `aoMarcar`; a folha só fecha no OK
 * @property {boolean} [remota] a pesquisa é da página (lista que vem do servidor aos poucos)
 * @property {boolean} [pesquisa] D-PROD-564: com o campo de pesquisa do sistema (true) ou sem ele (false); sem
 *   valor, só a lista longa ou do servidor tem pesquisa
 * @property {boolean} [carregando]
 * @property {boolean} [temMais]
 * @property {string} [dica] texto do campo de pesquisa
 * @property {string} [vazio] texto da lista sem opções
 * @property {string} [limpar] com texto, aparece a linha de limpar a escolha
 * @property {string} [acao] com texto, aparece o botão da ação extra (ex.: "Novo")
 * @property {string} [rodape]
 * @property {boolean} [maiusculas]
 * @property {string} [termo] D-PROD-524: o texto que já vem na pesquisa (app a partir do build com a D-PROD-524)
 * @property {boolean} [focar] D-PROD-524: a pesquisa abre já com o teclado
 * @property {(id: string) => void} [aoEscolher]
 * @property {(ids: string[]) => void} [aoMarcar]
 * @property {() => void} [aoLimpar]
 * @property {(termo: string) => void} [aoAcao]
 * @property {(texto: string) => void} [aoPesquisar]
 * @property {() => void} [aoPedirMais]
 * @property {(id: string, ligado: boolean) => void} [aoChavear] D-PROD-564: a pessoa trocou a chave de uma linha
 * @property {() => void} aoFechar a folha fechou (com ou sem escolha): o seletor volta ao estado fechado
 */

/**
 * O texto de um nó da página (o rótulo de uma opção desenhada com ícone ou negrito): o sistema escreve só o texto.
 * @param {unknown} no
 * @returns {string}
 */
export function textoDoNo(no) {
  if (no == null || typeof no === "boolean") return "";
  if (typeof no === "string" || typeof no === "number") return String(no);
  if (Array.isArray(no)) return no.map(textoDoNo).join("");
  if (isValidElement(no)) return textoDoNo(/** @type {any} */ (no.props).children);
  return "";
}

/** @param {OpcaoDoSistema[] | undefined} opcoes */
function opcoesParaOSistema(opcoes) {
  return (opcoes || []).map((o) => ({
    id: String(o.id ?? ""),
    rotulo: String(o.rotulo ?? ""),
    ...(o.detalhe ? { detalhe: String(o.detalhe) } : {}),
    ...(o.desativada ? { desativada: true } : {}),
    ...(o.grupo ? { grupo: String(o.grupo) } : {}),
    ...(o.busca ? { busca: String(o.busca) } : {}),
    ...(o.simbolo ? { simbolo: String(o.simbolo) } : {}),
    ...(o.tipo === "chave" ? { tipo: "chave", ligado: Boolean(o.ligado) } : {}),
  }));
}

/** @param {string[] | undefined} ids */
const idsParaOSistema = (ids) => (ids || []).map((v) => String(v ?? ""));

/**
 * O pedido inteiro, no formato do sistema.
 * @param {PedidoDeLista} p
 */
export function descreverLista(p) {
  // D-PROD-488: o Concluir da lista que marca vários é o verde do Salvar, com o ✓ escuro.
  // D-PROD-564: a lista só de chaves também fecha no Concluir.
  const soChaves = (p.opcoes || []).length > 0 && (p.opcoes || []).every((o) => o.tipo === "chave");
  const salvar = p.multipla || soChaves ? coresDoSalvar() : {};
  return {
    titulo: String(p.titulo || ""),
    opcoes: opcoesParaOSistema(p.opcoes),
    marcados: idsParaOSistema(p.marcados),
    multipla: Boolean(p.multipla),
    // D-PROD-501: pesquisa só em lista longa ou que vem do servidor. O app instalado até o build 1.0 (19)
    // abria inteira toda lista com pesquisa; dali em diante a folha abre sempre pela metade.
    // D-PROD-564: `pesquisa` explícita manda (true força, false tira); a lista só de chaves não pesquisa.
    pesquisa:
      typeof p.pesquisa === "boolean"
        ? p.pesquisa
        : !soChaves && (Boolean(p.remota) || (p.opcoes || []).length > LIMITE_SEM_PESQUISA),
    remota: Boolean(p.remota),
    carregando: Boolean(p.carregando),
    temMais: Boolean(p.temMais),
    ...(p.dica ? { dica: p.dica } : {}),
    ...(p.vazio ? { vazio: p.vazio } : {}),
    ...(p.limpar ? { limpar: p.limpar } : {}),
    ...(p.acao ? { acao: p.acao } : {}),
    ...(p.rodape ? { rodape: p.rodape } : {}),
    maiusculas: Boolean(p.maiusculas),
    ...(p.termo ? { termo: String(p.termo) } : {}),
    ...(p.focar ? { focar: true } : {}),
    ...(corDaAbaAtiva() ? { cor: corDaAbaAtiva() } : {}),
    ...(salvar.cor ? { corDoConcluir: salvar.cor } : {}),
    ...(salvar.corDoIcone ? { corDoIconeDoConcluir: salvar.corDoIcone } : {}),
  };
}

/**
 * Liga um seletor do celular à lista do sistema. Devolve `true` enquanto a folha do sistema cuida da lista: aí o
 * seletor NÃO desenha a folha dele. Devolve `false` no site, no Android, num app sem a lista e depois de uma falha.
 * @param {PedidoDeLista} p
 * @returns {boolean}
 */
export function useListaDoSistema(p) {
  const ref = useRef(p);
  ref.current = p;
  const [falhou, setFalhou] = useState(false);
  const aberta = Boolean(p.aberta);
  const noSistema = aberta && !falhou && listaDoSistemaDisponivel();
  /** O que o sistema já tem (para só mandar o que mudou). */
  const enviado = useRef({ opcoes: "", marcados: "", estado: "" });
  /** D-PROD-571 — a sessão da abertura no sistema agora. */
  const sessaoRef = useRef(/** @type {string | null} */ (null));

  // Fechou: a próxima abertura tenta o sistema de novo.
  useEffect(() => {
    if (!aberta && falhou) setFalhou(false);
  }, [aberta, falhou]);

  useEffect(() => {
    if (!noSistema) return undefined;
    let vivo = true;
    /** @type {null | (() => void)} */
    let semOuvir = null;
    const agora = () => ref.current;
    const sessao = novaSessaoNativa();
    sessaoRef.current = sessao;
    const descricao = { ...descreverLista(agora()), sessao };
    enviado.current = {
      opcoes: JSON.stringify(descricao.opcoes),
      marcados: JSON.stringify(descricao.marcados),
      estado: JSON.stringify([descricao.carregando, descricao.temMais, descricao.rodape || "", descricao.vazio || ""]),
    };
    try {
      // O teclado da página não fica por baixo da folha.
      /** @type {any} */ (document.activeElement)?.blur?.();
    } catch {
      // sem foco para tirar
    }
    ouvirListaNativa({
      aoMarcar: (ids) => {
        if (!vivo) return;
        enviado.current.marcados = JSON.stringify(ids);
        anotarEscolha();
        agora().aoMarcar?.(ids);
      },
      aoPesquisar: (texto) => {
        if (vivo) agora().aoPesquisar?.(texto);
      },
      aoPedirMais: () => {
        if (vivo) agora().aoPedirMais?.();
      },
      aoChavear: (id, ligado) => {
        if (!vivo) return;
        anotarEscolha();
        agora().aoChavear?.(id, ligado);
      },
      sessao,
    })
      .then((desliga) => {
        if (vivo) semOuvir = desliga;
        else desliga();
      })
      .catch(calado);

    abrirListaNativa(descricao)
      .then((/** @type {any} */ r) => {
        if (!vivo || (typeof r?.sessao === "string" && r.sessao !== sessao)) return;
        const a = agora();
        if (r?.limpou || r?.ids?.length) anotarEscolha();
        if (r?.limpou) a.aoLimpar?.();
        else if (r?.acao) a.aoAcao?.(String(r.termo || ""));
        else if (!a.multipla && Array.isArray(r?.ids) && r.ids.length) a.aoEscolher?.(String(r.ids[0]));
        a.aoFechar?.();
      })
      .catch(() => {
        // O sistema recusou (outra janela aberta, app antigo): a folha da página abre no lugar.
        if (vivo) setFalhou(true);
      });

    return () => {
      vivo = false;
      if (sessaoRef.current === sessao) sessaoRef.current = null;
      semOuvir?.();
      fecharListaNativa(sessao).catch(calado);
    };
  }, [noSistema]);

  // Com a folha aberta, a página manda só o que mudou: opções novas (lista do servidor), marcados, estado.
  const descricaoViva = noSistema
    ? {
        opcoes: JSON.stringify(opcoesParaOSistema(p.opcoes)),
        marcados: JSON.stringify(idsParaOSistema(p.marcados)),
        estado: JSON.stringify([Boolean(p.carregando), Boolean(p.temMais), p.rodape || "", p.vazio || ""]),
      }
    : null;
  const chaveViva = descricaoViva ? `${descricaoViva.opcoes}\n${descricaoViva.marcados}\n${descricaoViva.estado}` : "";
  useEffect(() => {
    if (!noSistema || !descricaoViva) return;
    const antes = enviado.current;
    /** @type {Record<string, unknown>} */
    const troca = {};
    if (descricaoViva.opcoes !== antes.opcoes) troca.opcoes = JSON.parse(descricaoViva.opcoes);
    if (descricaoViva.marcados !== antes.marcados) troca.marcados = JSON.parse(descricaoViva.marcados);
    if (descricaoViva.estado !== antes.estado) {
      const [carregando, temMais, rodape, vazio] = JSON.parse(descricaoViva.estado);
      troca.carregando = carregando;
      troca.temMais = temMais;
      troca.rodape = rodape;
      if (vazio) troca.vazio = vazio;
    }
    if (!Object.keys(troca).length) return;
    enviado.current = descricaoViva;
    if (sessaoRef.current) troca.sessao = sessaoRef.current;
    atualizarListaNativa(troca).catch(calado);
  }, [noSistema, chaveViva]);

  return noSistema;
}
