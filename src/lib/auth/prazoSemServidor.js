/**
 * D-PROD-692 — o prazo máximo de uso sem falar com o servidor: aparelho perdido ou de quem saiu da fazenda.
 *
 * Com internet, o servidor manda: a conta desativada ou com a senha trocada cai na primeira resposta. Sem internet, o
 * aparelho abre os dados salvos por até `DIAS_SEM_SERVIDOR` dias contados da última resposta dele; depois pede internet.
 * Vencer o prazo só fecha a tela: a fila de envio e os dados salvos continuam no aparelho.
 *
 * O relógio do aparelho pode ser mudado, então conta-se o tempo que passou, e não a data: o relógio que volta não
 * devolve dias, e cada volta de mais de uma hora gasta um dia. Quem ficou com o relógio errado no campo perde um dia do
 * prazo, e não o acesso.
 */

const DIA = 24 * 3600 * 1000;
const FOLGA_DO_RELOGIO = 3600 * 1000;
const CHAVE = 'maike_prazo_sem_servidor';
/** Entre duas respostas do servidor, só regrava depois disto: são muitas por minuto. */
const REGRAVAR_MS = 60 * 1000;

export const DIAS_SEM_SERVIDOR = 30;

/** @typedef {{ confirmado: number, visto: number, usado: number }} PrazoSemServidor a última resposta, a última conferida e o tempo gasto (ms) */

const armazenamento = () => {
  try {
    return typeof window === 'undefined' ? null : (window.localStorage ?? null);
  } catch {
    return null;
  }
};

/** @returns {PrazoSemServidor|null} */
const ler = () => {
  try {
    const p = JSON.parse(armazenamento()?.getItem(CHAVE) ?? 'null');
    return [p?.confirmado, p?.visto, p?.usado].every(Number.isFinite) ? p : null;
  } catch {
    return null;
  }
};

/** @param {PrazoSemServidor} prazo */
const gravar = (prazo) => {
  try {
    armazenamento()?.setItem(CHAVE, JSON.stringify(prazo));
  } catch {
    // Sem armazenamento, o app nem abre sem internet.
  }
};

/** O prazo depois de passar até `agora`. Pura. @param {PrazoSemServidor} p @param {number} agora @returns {PrazoSemServidor} */
export const passarTempo = (p, agora) => {
  const passou = agora - p.visto;
  let usado = p.usado;
  if (passou < -FOLGA_DO_RELOGIO) usado += DIA;
  // O relógio estava antes da última resposta do servidor (bateria zerada, por exemplo) e foi acertado: o salto é o acerto.
  else if (p.visto < p.confirmado - FOLGA_DO_RELOGIO && agora >= p.confirmado) usado = Math.max(usado, agora - p.confirmado);
  else usado += Math.max(0, passou);
  return { confirmado: p.confirmado, visto: agora, usado };
};

/** O servidor respondeu com a sessão válida: o prazo recomeça. */
export const servidorRespondeu = () => {
  const agora = Date.now();
  const p = ler();
  if (p && p.usado === 0 && p.visto === p.confirmado && Math.abs(agora - p.confirmado) < REGRAVAR_MS) return;
  gravar({ confirmado: agora, visto: agora, usado: 0 });
};

/** Conta o tempo até agora e diz se o prazo acabou. Aparelho que ainda não tinha a conta começa hoje. */
export const prazoSemServidorAcabou = () => {
  const agora = Date.now();
  const p = passarTempo(ler() ?? { confirmado: agora, visto: agora, usado: 0 }, agora);
  gravar(p);
  return p.usado > DIAS_SEM_SERVIDOR * DIA;
};

/** Saiu da conta: a próxima entrada começa do zero. */
export const esquecerPrazoSemServidor = () => {
  try {
    armazenamento()?.removeItem(CHAVE);
  } catch {
    // Nada a fazer.
  }
};
