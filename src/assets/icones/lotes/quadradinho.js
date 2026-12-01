/**
 * GUIA RÁPIDO — MOLDURA DO ÍCONE DO LOTE NO MAPA (o "quadradinho" branco com a ponteira)
 *
 * 1. GEOMETRIA DO CARD: CARD_FRAC, FAIXA_CONTAGEM e as folgas, logo abaixo.
 *    O card é a parte de cima, sem a ponteira. Os animais ficam na faixa de cima do card;
 *    a faixa de baixo é da quantidade de cabeças e nenhum animal entra nela.
 * 2. TAMANHO NO MAPA: LARGURA_MARCADOR_PX. O mapa desenha o marcador do lote com esta
 *    largura (a altura acompanha a proporção do desenho).
 * 3. DESENHO DA MOLDURA: QUADRADINHO_SVG é o arquivo quadradinho.svg do proprietário, como
 *    veio. Para trocar, cole o SVG novo inteiro entre as aspas simples, com viewBox de
 *    largura 1000, e confira CARD_FRAC.
 * Instruções completas: README.md nesta pasta.
 */

// GEOMETRIA DO CARD — EDITE AQUI.
// Fração da altura do desenho ocupada pelo card (o resto, embaixo, é a ponteira).
export const CARD_FRAC = 0.8851;
// Linha que separa os animais da contagem, em fração da altura do card: os animais ficam
// de 0 até 0.66; os 34% de baixo são da quantidade de cabeças.
export const FAIXA_CONTAGEM = 0.66;
// Folga entre os animais e as laterais do card, em fração da largura do card.
export const FOLGA_LATERAL = 0.13;
// Folga entre o topo do card e o animal mais alto, em fração da altura do card.
export const FOLGA_TOPO = 0.10;

// TAMANHO DO MARCADOR DO LOTE NO MAPA, em pixels de largura.
export const LARGURA_MARCADOR_PX = 44;

// BORDA SÓLIDA CINZA CLARO — quadradinho com cantos bem arredondados (r=220).
export const COR_BORDA_MOLDURA = "#d8dee6";
// Largura visível para dentro: 3,8% da largura do marcador.
export const BORDA_MOLDURA_PCT = 3.8;

// DESENHO DA MOLDURA: meio quadradinho com cantos arredondados (ponteira aplicada no svgMarcadorLote).
export const QUADRADINHO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 961.94"><path d="M 220,0 L 780,0 A 220,220 0 0 1 1000,220 L 1000,595 A 220,220 0 0 1 780,815 L 220,815 A 220,220 0 0 1 0,595 L 0,220 A 220,220 0 0 1 220,0 Z" fill="#ffffff" stroke="#ffffff" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/></svg>';
