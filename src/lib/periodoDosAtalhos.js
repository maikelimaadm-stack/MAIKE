/**
 * D-PROD-567 — os atalhos do filtro de período ("Hoje", "7 dias", "Este mês", "Mês passado") contados a partir do
 * "hoje" da FAZENDA (texto AAAA-MM-DD, no fuso da empresa; ver `src/lib/diaCivil.js` e `useDiaCivil`), e não do
 * relógio do aparelho: quem viaja para outro fuso, perto da meia-noite, via o dia errado. Só aritmética de dia em texto.
 */
import { ehDiaValido, hojeNoFuso, somarDias } from './diaCivil.js';

/**
 * O período de um atalho a partir do dia `hoje` (AAAA-MM-DD). Sem `hoje` válido, o dia do aparelho (o de antes).
 * @param {'hoje'|'7d'|'mes'|'mesPassado'} qual @param {string|null|undefined} hoje
 * @returns {{ de: string, ate: string } | null}
 */
export const periodoDoAtalho = (qual, hoje) => {
  const dia = ehDiaValido(hoje) ? /** @type {string} */ (hoje) : hojeNoFuso(null);
  const inicioDoMes = `${dia.slice(0, 8)}01`;
  if (qual === 'hoje') return { de: dia, ate: dia };
  if (qual === '7d') return { de: somarDias(dia, -6), ate: dia };
  if (qual === 'mes') return { de: inicioDoMes, ate: dia };
  if (qual === 'mesPassado') {
    const fim = somarDias(inicioDoMes, -1);
    return { de: `${fim.slice(0, 8)}01`, ate: fim };
  }
  return null;
};
