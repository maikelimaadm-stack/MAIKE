/**
 * D-PROD-505 — no iPhone, o pop-up de escolha preso a um botão da página é o do sistema.
 *
 * A página descreve as opções e entrega o botão; o aparelho abre o pop-up preso a ele, com a marca na opção
 * escolhida, e devolve a escolha. Quem age continua sendo a página. No site, no Android, num app instalado sem o
 * pop-up e em qualquer falha, a página abre o pop-up dela, com as mesmas opções na mesma ordem.
 *
 * Este arquivo não pergunta pela plataforma: quem sabe se o app instalado traz o pop-up é `abasNativasIos.js`.
 */
import { abrirMenuNativo, menuDoSistemaDisponivel } from "./abasNativasIos.js";

/**
 * @typedef {{ id: string, titulo: string, simbolo?: string, marcado?: boolean, destrutivo?: boolean,
 *   grupo?: boolean }} OpcaoDoMenu
 */

/** O app instalado abre o pop-up do sistema? */
export const menuDoSistemaLigado = () => menuDoSistemaDisponivel();

/**
 * Abre o pop-up do sistema preso a `botao`.
 * @param {HTMLElement | null} botao
 * @param {{ titulo?: string, opcoes: OpcaoDoMenu[] }} pedido
 * @returns {Promise<{ id: string } | { cancelou: true } | null>} `null`: o sistema não abriu; a página abre o dela
 */
export async function abrirMenuDoSistema(botao, { titulo = "", opcoes }) {
  if (!botao || !menuDoSistemaDisponivel() || !opcoes?.length) return null;
  const r = botao.getBoundingClientRect();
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
      })
    );
    if (resposta && typeof resposta.id === "string") return { id: resposta.id };
    return { cancelou: true };
  } catch {
    return null;
  }
}
