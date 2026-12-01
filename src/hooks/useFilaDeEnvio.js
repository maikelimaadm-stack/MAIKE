import { useCallback, useEffect, useState } from 'react';
import { lerFilaDeEnvio, eventosDaFilaDeEnvio } from '@/services/sincronizacaoService';
import { getOfflineTenant } from '@/lib/offline/offlineTenant';

/**
 * D-PROD-295 — a fila de envio desta sessão, sempre atual (escuta as mudanças
 * das duas filas e a volta da internet).
 *
 * `carregado`: já leu a fila uma vez (antes disso os números são 0 só por não ter lido).
 *
 * Etapa 1b do SQLite (TESTE 42): o hook fica montado em vários lugares ao mesmo tempo (menu, botão, aviso, janela).
 * Antes cada um lia a fila inteira a cada evento, sem espera, e trocava o estado mesmo sem mudança. Agora:
 *  - UMA leitura compartilhada por todos os que estão montados;
 *  - eventos seguidos viram uma leitura só (espera de ~200 ms depois do último);
 *  - o estado só muda (e a tela só redesenha) quando o resultado mudou.
 *
 * Etapa 1c (segunda revisão):
 *  - leitura que falhou (banco do aparelho ocupado ou indisponível) tenta de novo sozinha depois de
 *    `ESPERA_DEPOIS_DE_ERRO_MS`, enquanto houver alguém montado (antes, se a primeira falhasse, `carregado` ficava
 *    falso até o próximo evento da fila — o aviso de sincronização nunca aparecia);
 *  - a leitura guardada é da conta (tenant) que a fez: depois de trocar de conta, quem monta não vê a fila da anterior.
 */

/** Espera depois de um evento, para juntar os seguidos numa leitura. */
export const ESPERA_DA_FILA_MS = 200;
/** Espera para tentar de novo depois de uma leitura que falhou. */
export const ESPERA_DEPOIS_DE_ERRO_MS = 5000;

/** @typedef {{aguardando: number, atencao: number, enviando: boolean, itens: any[], outrosAguardando: number, carregado: boolean}} EstadoDaFila */

/** @type {EstadoDaFila} */
const VAZIO = Object.freeze({ aguardando: 0, atencao: 0, enviando: false, itens: [], outrosAguardando: 0, carregado: false });

/** @type {Set<(estado: EstadoDaFila) => void>} */
const ouvintes = new Set();
/** @type {EstadoDaFila|null} */
let ultimo = null;
let ultimoTexto = '';
/** A conta (tenant) de quem fez a última leitura. */
let donoDoUltimo = /** @type {string|null} */ (null);

/** A última leitura, se for da conta de agora. */
const ultimoDaConta = () => (ultimo && donoDoUltimo === getOfflineTenant() ? ultimo : null);
/** @type {ReturnType<typeof setTimeout>|null} */
let agendada = null;
/** @type {Promise<void>|null} */
let lendo = null;
let lerDeNovo = false;
/** @type {string[]} */
let eventosLigados = [];

const agendar = (/** @type {number} */ ms = ESPERA_DA_FILA_MS) => {
  if (agendada) return;
  agendada = setTimeout(() => {
    agendada = null;
    void ler();
  }, ms);
};

/** Uma leitura para todos; o que chega durante ela vira UMA leitura depois. */
const ler = () => {
  if (lendo) {
    lerDeNovo = true;
    return lendo;
  }
  let falhou = false;
  lendo = (async () => {
    try {
      const dono = getOfflineTenant();
      const r = await lerFilaDeEnvio();
      const texto = JSON.stringify(r);
      if (texto === ultimoTexto && ultimo && donoDoUltimo === dono) return;
      ultimoTexto = texto;
      donoDoUltimo = dono;
      ultimo = { ...r, carregado: true };
      for (const avisar of ouvintes) avisar(ultimo);
    } catch {
      // fica o que já estava; tenta de novo daqui a pouco (ou no próximo evento, o que vier antes)
      falhou = true;
    }
  })().finally(() => {
    lendo = null;
    if (lerDeNovo) {
      lerDeNovo = false;
      agendar();
    } else if (falhou && ouvintes.size) {
      agendar(ESPERA_DEPOIS_DE_ERRO_MS);
    }
  });
  return lendo;
};

const aoEvento = () => agendar();

const ligarEventos = () => {
  if (eventosLigados.length || typeof window === 'undefined') return;
  eventosLigados = [...eventosDaFilaDeEnvio(), 'online', 'offline'];
  eventosLigados.forEach((e) => window.addEventListener(e, aoEvento));
};

const desligarEventos = () => {
  if (ouvintes.size || typeof window === 'undefined') return;
  eventosLigados.forEach((e) => window.removeEventListener(e, aoEvento));
  eventosLigados = [];
  if (agendada) {
    clearTimeout(agendada);
    agendada = null;
  }
};

/** Só para teste: esquece a leitura compartilhada (como se o app abrisse de novo). */
export const reiniciarFilaDeEnvioDeTeste = () => {
  ouvintes.clear();
  desligarEventos();
  ultimo = null;
  ultimoTexto = '';
  donoDoUltimo = null;
  lendo = null;
  lerDeNovo = false;
};

/**
 * @returns {EstadoDaFila & {recarregar: () => void}}
 */
export function useFilaDeEnvio() {
  const [estado, setEstado] = useState(() => ultimoDaConta() ?? VAZIO);

  useEffect(() => {
    ouvintes.add(setEstado);
    ligarEventos();
    const daConta = ultimoDaConta();
    if (daConta) setEstado(daConta);
    // Quem monta pede uma leitura logo (os que montam juntos dividem a mesma).
    agendar(0);
    return () => {
      ouvintes.delete(setEstado);
      desligarEventos();
    };
  }, []);

  // "Recarregar" (depois de uma ação na janela): lê já, para todos.
  const recarregar = useCallback(() => {
    void ler();
  }, []);

  return { ...estado, recarregar };
}
