/**
 * D-PROD-426 — a biblioteca do mapa do site (MapLibre) carrega só quando um mapa dela vai abrir.
 *
 * Antes ela vinha no pacote inicial (≈1 MB dos 2,5 MB): o celular lia e preparava esse código a cada abertura do
 * app, mesmo com o mapa do Google ligado, que não usa nada dela. Agora quem cria um mapa MapLibre espera
 * `carregarMapLibre()` (ou o gancho `useMapLibrePronta`), e o resto do código continua chamando
 * `createEditorMap`, `new maplibregl.Marker(...)` etc. como antes — a biblioteca já está carregada quando eles rodam.
 */
import { useEffect, useState } from "react";
import { avisarArquivoNaoVeio } from "@/lib/app/arquivoNaoVeio";

/** @type {any} */
let modulo = null;
/** @type {Promise<any> | null} */
let pedido = null;

/** O último pedido falhou (D-PROD-474): com internet, quase sempre é a janela numa versão antiga do site. */
let falhou = false;

/** `true` quando o último carregamento da biblioteca falhou. */
export function mapLibreNaoVeio() {
  return falhou;
}

/** A biblioteca, se já carregou; senão `null` (não pede nada). */
export function mapLibreCarregada() {
  return modulo;
}

/**
 * Carrega a biblioteca e o CSS dela (uma vez; pedidos ao mesmo tempo dividem o mesmo carregamento). Falhou (sem
 * internet no site, arquivo que não veio): o próximo pedido tenta de novo.
 * @returns {Promise<any>}
 */
export function carregarMapLibre() {
  if (modulo) return Promise.resolve(modulo);
  if (!pedido) {
    pedido = Promise.all([import("maplibre-gl"), import("maplibre-gl/dist/maplibre-gl.css")])
      .then(([m]) => {
        modulo = m?.default ?? m;
        falhou = false;
        return modulo;
      })
      .catch((erro) => {
        pedido = null;
        falhou = true;
        // D-PROD-477: no site, o arquivo que não veio quase sempre é versão nova publicada: confere já e avisa.
        avisarArquivoNaoVeio();
        throw erro;
      });
  }
  return pedido;
}

/**
 * `true` quando dá para criar o mapa: a biblioteca carregou — ou o carregamento falhou, e quem cria o mapa mostra a
 * falha pelo caminho de sempre (`createEditorMap` lança e a tela mostra "Mapa indisponível").
 * @param {boolean} [ligar] `false`: não carrega (ex.: o Mapa Geral com o mapa do Google)
 */
export function useMapLibrePronta(ligar = true) {
  const [pronta, setPronta] = useState(() => modulo !== null);
  useEffect(() => {
    if (!ligar || pronta) return undefined;
    let vivo = true;
    const fim = () => {
      if (vivo) setPronta(true);
    };
    carregarMapLibre().then(fim, fim);
    return () => {
      vivo = false;
    };
  }, [ligar, pronta]);
  return ligar && pronta;
}
