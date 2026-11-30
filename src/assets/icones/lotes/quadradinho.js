import { COR_MOLDURA_MAPA, FRAC_BORDA_MAPA, svgPonteiraMapa } from '../molduraMapa.js';

/**
 * GUIA RÁPIDO — MOLDURA DO ÍCONE DO LOTE NO MAPA (o "quadradinho" branco com a ponteira)
 *
 * 1. GEOMETRIA DO CARD: CARD_FRAC, FAIXA_CONTAGEM e as folgas, logo abaixo.
 *    O card é a parte de cima, sem a ponteira. Os animais ficam na faixa de cima do card;
 *    a faixa de baixo é da quantidade de cabeças e nenhum animal entra nela.
 * 2. TAMANHO NO MAPA: LARGURA_MARCADOR_PX. O mapa desenha o marcador do lote com esta
 *    largura (a altura acompanha a proporção do desenho).
 * 3. DESENHO DA MOLDURA: QUADRADINHO_SVG conserva as dimensões e os cantos do card.
 *    A ponteira é composta separadamente pela geometria comum de molduraMapa.js.
 *    O viewBox de largura 1000 e CARD_FRAC preservam o encaixe dos animais e da contagem.
 * Instruções completas: README.md nesta pasta.
 */

// GEOMETRIA DO CARD — EDITE AQUI.
// Fração da altura do desenho ocupada pelo card (o resto, embaixo, é a ponteira).
export const CARD_FRAC = 0.8851;
// Linha que separa os animais da contagem, em fração da altura do card: os animais ficam
// de 0 até 0.66; os 34% de baixo são da quantidade de cabeças.
export const FAIXA_CONTAGEM = 0.66;
// Folga entre os animais e as laterais do card, em fração da largura do card.
export const FOLGA_LATERAL = 0.05;
// Folga entre o topo do card e o animal mais alto, em fração da altura do card.
export const FOLGA_TOPO = 0.04;

// TAMANHO DO MARCADOR DO LOTE NO MAPA, em pixels de largura.
export const LARGURA_MARCADOR_PX = 44;

// Moldura aprovada: cinza claro, contorno reforçado e ponteira preenchida.
export const COR_BORDA_MOLDURA = COR_MOLDURA_MAPA;
// Largura visível para dentro: 5% de 44 px ≈ 2,2 px, igual à proporção do ponto.
export const BORDA_MOLDURA_PCT = FRAC_BORDA_MAPA * 100;

// Corpo do card: mesmas dimensões e cantos; a ponteira comum é desenhada depois.
export const QUADRADINHO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 961.94"><path d="M132.009345794 0H867.990654206C941.588785047 0 1000 58.4112149533 1000 132.009345794V723.130841121C1000 796.728971963 941.588785047 855.140186916 867.990654206 855.140186916H132.009345794C58.4112149533 855.140186916 0 796.728971963 0 723.130841121V132.009345794C0 58.4112149533 58.4112149533 0 132.009345794 0Z" fill="#ffffff" stroke="#ffffff" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// A parte de baixo usa a mesma ponteira normalizada dos pontos. Não muda o card nem o viewBox.
export const PONTEIRA_MOLDURA_SVG = svgPonteiraMapa(500, 855.140186916, 961.94 - 855.140186916, 'lote');
