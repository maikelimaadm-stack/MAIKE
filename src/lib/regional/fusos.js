/**
 * D-PROD-711 — os fusos que a propriedade pode escolher fora do Brasil: nomes IANA dos países do catálogo. O servidor
 * aceita qualquer nome IANA; a lista cresce junto com `paises.js`. O fuso é da PROPRIEDADE e nunca se adivinha pelo
 * endereço, pelo país da empresa ou pelo aparelho.
 */
import { PAISES } from './paises.js';
import { t } from '@/lib/i18n';

/** Minutos do fuso em relação ao UTC num instante. @param {string} fuso @param {Date} quando */
const minutosDoUtc = (fuso, quando) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: fuso, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
      .formatToParts(quando)
      .map((x) => [x.type, Number(x.value)]),
  );
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - quando.getTime()) / 60000);
};

/** "UTC−5", "UTC+9:30". @param {number} minutos */
const textoDoUtc = (minutos) => {
  const m = Math.abs(minutos);
  return t("common.utc", "UTC{{valor}}{{m}}{{valor2}}", { valor: minutos < 0 ? '−' : '+', m: Math.floor(m / 60), valor2: m % 60 ? `:${String(m % 60).padStart(2, '0')}` : '' });
};

/** A hora do fuso em janeiro e em julho; diferentes onde há horário de verão ("UTC−6 / UTC−5"). @param {string} fuso @param {number} ano */
export const horaDoFuso = (fuso, ano = new Date().getFullYear()) => {
  const horas = [0, 6].map((mes) => minutosDoUtc(fuso, new Date(Date.UTC(ano, mes, 15, 12)))).sort((a, b) => a - b);
  return horas[0] === horas[1] ? textoDoUtc(horas[0]) : `${textoDoUtc(horas[0])} / ${textoDoUtc(horas[1])}`;
};

/** @type {ReadonlyArray<{ value: string, label: string }>|null} */
let deFora = null;

/** Os fusos dos outros países do catálogo, por país. Um fuso que o aparelho não conhece fica de fora. */
export const fusosDeOutrosPaises = () => {
  deFora ??= Object.freeze(
    Object.entries(PAISES)
      .filter(([codigo]) => codigo !== 'BR')
      .sort(([, a], [, b]) => a.nome.localeCompare(b.nome, 'pt-BR'))
      .flatMap(([, pais]) =>
        pais.fusos.flatMap((fuso) => {
          try {
            return [{ value: fuso, label: `${horaDoFuso(fuso)} · ${pais.nome}, ${String(fuso.split('/').at(-1)).replaceAll('_', ' ')}` }];
          } catch {
            return [];
          }
        }),
      ),
  );
  return deFora;
};
