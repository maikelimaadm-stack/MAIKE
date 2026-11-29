/**
 * D-PROD-384 — a imagem do nome do pasto no mapa do app: letra branca em negrito com sombra preta (legível no
 * satélite), o nome em cima e os hectares embaixo, menores. Desenhada já no tamanho do degrau da letra e na
 * densidade da tela (nítida, sem reduzir imagem). Mesma chave = mesma imagem: nunca é desenhada duas vezes.
 */
import { FAMILIA_NOME } from "@/lib/maplibre/nomesNoMapa.js";
import { baseDoTexto, contextoDeDesenho, lerPixelsDoCanvas } from "@/lib/maplibre/lotesNoMapa.js";
import { LETRA_DA_AREA_PX, LETRA_DO_NOME_PX } from "./regrasDosNomes.js";

export const COR_DA_LETRA = "#ffffff";
/**
 * A sombra da letra: preta, um pouco para baixo e para a direita, espalhada. Suave (55%, perto da letra): a sombra
 * preta cheia fazia um contorno granulado ("ruído") em volta das letras em cima do satélite.
 */
export const SOMBRA_DA_LETRA = Object.freeze({ cor: "rgba(0, 0, 0, 0.55)", dx: 1, dy: 1, espalha: 3 });
/** Margem em volta do texto (px) para a sombra não ser cortada; igual dos quatro lados (o meio da imagem é o do texto). */
export const MARGEM_DA_SOMBRA_PX = SOMBRA_DA_LETRA.espalha + Math.max(SOMBRA_DA_LETRA.dx, SOMBRA_DA_LETRA.dy);
/** Altura de cada linha = letra × isto. */
export const ALTURA_DA_LINHA = 1.15;

/** @param {number} px */
const letra = (px) => `700 ${px}px ${FAMILIA_NOME}`;

/**
 * As linhas do nome no fator da letra: o texto de cima e, se houver, o de baixo.
 * @param {string} texto @param {string | null} embaixo @param {number} fator
 */
export function linhasDaImagem(texto, embaixo, fator) {
  const linhas = [{ texto, px: Math.round(LETRA_DO_NOME_PX * fator * 4) / 4 }];
  if (embaixo) linhas.push({ texto: embaixo, px: Math.round(LETRA_DA_AREA_PX * fator * 4) / 4 });
  return linhas.filter((l) => l.texto.length > 0);
}

/** A chave da imagem: o que ela desenha. @param {ReturnType<typeof linhasDaImagem>} linhas */
export function chaveDaImagemDoNome(linhas) {
  const sombra = `${SOMBRA_DA_LETRA.cor}|${SOMBRA_DA_LETRA.dx}|${SOMBRA_DA_LETRA.dy}|${SOMBRA_DA_LETRA.espalha}`;
  return `mg-nome-app|${COR_DA_LETRA}|${sombra}|${JSON.stringify(linhas.map((l) => [l.texto, l.px]))}`;
}

/**
 * Tamanho do texto (px CSS), sem a margem. Sem canvas (teste), uma estimativa de 0,6 × letra por caractere.
 * @param {ReturnType<typeof linhasDaImagem>} linhas
 */
export function medirImagemDoNome(linhas) {
  const ctx = contextoDeDesenho(1, 1);
  let w = 0;
  let h = 0;
  for (const l of linhas) {
    let lw = 0.6 * l.px * l.texto.length;
    if (ctx) {
      ctx.font = letra(l.px);
      const medida = Number(ctx.measureText?.(l.texto)?.width);
      if (Number.isFinite(medida)) lw = medida;
    }
    w = Math.max(w, lw);
    h += l.px * ALTURA_DA_LINHA;
  }
  return { w: Math.ceil(w) + 2 * MARGEM_DA_SOMBRA_PX, h: Math.ceil(h) + 2 * MARGEM_DA_SOMBRA_PX };
}

/**
 * Desenha a imagem do nome.
 * @param {{ linhas: ReturnType<typeof linhasDaImagem>, pixelRatio: number }} p
 * @returns {Promise<import('@/lib/maplibre/lotesNoMapa.js').Raster | null>}
 */
export async function desenharImagemDoNome({ linhas, pixelRatio }) {
  if (!linhas.length) return null;
  const { w, h } = medirImagemDoNome(linhas);
  const largura = Math.max(1, Math.round(w * pixelRatio));
  const altura = Math.max(1, Math.round(h * pixelRatio));
  const ctx = contextoDeDesenho(largura, altura);
  if (!ctx) return null;
  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.textAlign = "center";
  // a sombra é desenhada pelo canvas em px da imagem: acompanha a densidade da tela
  ctx.shadowColor = SOMBRA_DA_LETRA.cor;
  ctx.shadowOffsetX = SOMBRA_DA_LETRA.dx * pixelRatio;
  ctx.shadowOffsetY = SOMBRA_DA_LETRA.dy * pixelRatio;
  ctx.shadowBlur = SOMBRA_DA_LETRA.espalha * pixelRatio;
  ctx.fillStyle = COR_DA_LETRA;
  let topo = MARGEM_DA_SOMBRA_PX;
  for (const l of linhas) {
    ctx.font = letra(l.px);
    const alturaDaLinha = l.px * ALTURA_DA_LINHA;
    ctx.fillText(l.texto, w / 2, baseDoTexto(ctx, l.texto, topo + alturaDaLinha / 2));
    topo += alturaDaLinha;
  }
  const imagem = lerPixelsDoCanvas(ctx, largura, altura);
  return imagem ? { imagem, pixelRatio, w, h } : null;
}

/**
 * Pedido da imagem (chave + como desenhar), para o `garantirImagens`.
 * @param {ReturnType<typeof linhasDaImagem>} linhas @param {number} pixelRatio
 */
export function pedidoDaImagemDoNome(linhas, pixelRatio) {
  return { chave: chaveDaImagemDoNome(linhas), gerar: () => desenharImagemDoNome({ linhas, pixelRatio }) };
}
