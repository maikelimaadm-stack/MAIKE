import { ehAndroid, ehIos } from './plataforma';

/** D-PROD-812 — em que aparelho se está, com o nome que o aplicativo do MAK Studio usa em "Onde aparece". @returns {'ios'|'android'|'web'} */
export const ondeRoda = () => (ehIos() ? 'ios' : ehAndroid() ? 'android' : 'web');
