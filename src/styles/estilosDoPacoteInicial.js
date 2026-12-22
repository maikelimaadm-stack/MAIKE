/**
 * Os estilos do Mapa Geral e das janelas dele continuam no pacote inicial, nesta ordem, embora o código do mapa venha
 * depois (D-PROD-701). A ordem dos estilos decide qual regra vale quando duas empatam: carregados mais tarde, eles
 * passariam por cima do `index.css` e mudariam telas que hoje estão certas.
 */
import "@/styles/atividades-sem-areas.css";
import "@/styles/mk-detalhes-pasto.css";
import "@/styles/mk-dp-casca-v13.css";
import "@/styles/lancar-atividade.css";
import "@/styles/acoes-lote-modulos.css";
import "@/styles/mapa-controles-v13.css";
import "@/styles/editor-no-mapa.css";
import "@/styles/mk-chave.css";
