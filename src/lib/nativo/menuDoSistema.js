/**
 * D-PROD-505 — no iPhone, o pop-up de escolha preso a um botão da página é o do sistema.
 *
 * A página descreve as opções e entrega o botão; o aparelho abre o pop-up preso a ele, com a marca na opção
 * escolhida, e devolve a escolha. Quem age continua sendo a página. No site, no Android, num app instalado sem o
 * pop-up e em qualquer falha, a página abre o pop-up dela, com as mesmas opções na mesma ordem.
 *
 * Este arquivo não pergunta pela plataforma: quem sabe se o app instalado traz o pop-up é `abasNativasIos.js`.
 */
import { anotarEscolha } from "@/lib/app/camposMexidos";
import { abrirMenuNativo, fecharMenuNativo, menuDoSistemaDisponivel, novaSessaoNativa } from "./abasNativasIos.js";

/**
 * @typedef {{ id: string, titulo: string, simbolo?: string, marcado?: boolean, destrutivo?: boolean,
 *   grupo?: boolean }} OpcaoDoMenu
 */

/** O app instalado abre o pop-up do sistema? */
export const menuDoSistemaLigado = () => menuDoSistemaDisponivel();

/**
 * Abre o pop-up do sistema preso a `botao`.
 *
 * D-PROD-571 — `sinal`: quem abriu desistiu (a tela saiu, o menu fechou por fora). O pop-up desta abertura fecha
 * sem escolha (ou nem abre) e a resposta é `{ cancelou: true }`; cada abertura leva a sua `sessao`, então um
 * pop-up novo nunca é fechado pela desistência de um antigo.
 * @param {HTMLElement | null} botao
 * @param {{ titulo?: string, opcoes: OpcaoDoMenu[] }} pedido
 * @param {{ sinal?: AbortSignal }} [opcoesDaAbertura]
 * @returns {Promise<{ id: string } | { cancelou: true } | null>} `null`: o sistema não abriu; a página abre o dela
 */
export async function abrirMenuDoSistema(botao, { titulo = "", opcoes }, { sinal } = {}) {
  if (!botao || !menuDoSistemaDisponivel() || !opcoes?.length) return null;
  if (sinal?.aborted) return { cancelou: true };
  const r = botao.getBoundingClientRect();
  const sessao = novaSessaoNativa();
  const desistir = () => {
    Promise.resolve()
      .then(() => fecharMenuNativo(sessao))
      .catch(() => {
        // app de antes da D-PROD-571: o pop-up fica até a pessoa tocar; a resposta é ignorada abaixo
      });
  };
  sinal?.addEventListener("abort", desistir, { once: true });
  try {
    const resposta = /** @type {any} */ (
      await abrirMenuNativo({
        titulo,
        opcoes: opcoes.map((o) => ({
          id: String(o.id),
          titulo: String(o.titulo),
          ...(o.simbolo ? { simbolo: o.simbolo } : {}),
          ...(o.marcado ? { marcado: true } : {}),
          ...(o.destrutivo ? { destrutivo: true } : {}),
          ...(o.grupo ? { grupo: true } : {}),
        })),
        x: r.left,
        y: r.top,
        largura: r.width,
        altura: r.height,
        sessao,
      })
    );
    if (sinal?.aborted) return { cancelou: true };
    if (typeof resposta?.sessao === "string" && resposta.sessao !== sessao) return { cancelou: true };
    if (resposta && typeof resposta.id === "string") {
      anotarEscolha();
      return { id: resposta.id };
    }
    return { cancelou: true };
  } catch {
    return sinal?.aborted ? { cancelou: true } : null;
  } finally {
    sinal?.removeEventListener("abort", desistir);
  }
}
