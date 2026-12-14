/**
 * Dados FICTÍCIOS da "Fazenda Demonstração" (conta demo dos revisores das lojas).
 * Nenhum nome, documento ou coordenada aqui é de pessoa ou propriedade real.
 * Datas em dias relativos à âncora fixa (`ANCORA`, ver demoRevisorLib.mjs).
 */

import { hectaresDoPoligono } from './demoRevisorLib.mjs';

/** Retângulo [lat, lng] em torno de um canto (graus). Região fictícia no Pantanal de MT. */
const ret = (lat, lng, h, w) => [
  [lat, lng],
  [lat, lng + w],
  [lat - h, lng + w],
  [lat - h, lng],
];
const L0 = -16.3;
const G0 = -56.58;

export const SETORES = [
  { chave: 'sede', nome: 'Sede', sigla: 'SED', tipo: 'Próprio' },
  { chave: 'retiro', nome: 'Retiro do Córrego', sigla: 'RET', tipo: 'Próprio' },
];

const area = (chave, nome, setor, tipo_pastagem, cor, coords, extra = {}) => ({
  chave, nome, setor, tipo_pastagem, cor, coords, ha: hectaresDoPoligono(coords), ...extra,
});
export const AREAS = [
  area('sede', 'Pasto da Sede', 'sede', 'Braquiária Marandu', '#22c55e', ret(L0, G0, 0.007, 0.010)),
  area('acude', 'Pasto do Açude', 'sede', 'Mombaça', '#16a34a', ret(L0, G0 + 0.0115, 0.007, 0.012)),
  area('boavista', 'Pasto Boa Vista', 'sede', 'Braquiária Marandu', '#15803d', ret(L0, G0 + 0.0245, 0.007, 0.011)),
  area('maternidade', 'Piquete Maternidade', 'sede', 'Braquiária Decumbens', '#4ade80', ret(L0 - 0.0085, G0, 0.004, 0.006)),
  area('cedro', 'Pasto do Cedro', 'retiro', 'Mombaça', '#84cc16', ret(L0 - 0.0085, G0 + 0.0075, 0.007, 0.010)),
  area('lagoa', 'Pasto da Lagoa', 'retiro', 'Braquiária Humidicola', '#65a30d', ret(L0 - 0.0085, G0 + 0.0185, 0.007, 0.011)),
  area('novo', 'Pasto Novo (Recria)', 'retiro', 'Piatã', '#a3e635', ret(L0 - 0.0165, G0, 0.006, 0.012)),
  { ...area('reserva', 'Reserva Legal', 'retiro', null, '#166534', ret(L0 - 0.0165, G0 + 0.0135, 0.006, 0.013)), tipo_cultura: 'Reserva' },
  { ...area('curral', 'Curral e Embarcadouro', 'sede', null, '#a16207', ret(L0 - 0.0135, G0, 0.0018, 0.0028)), tipo_cultura: 'Infraestrutura' },
];

export const ESTACOES = [
  { nome: 'Águas 2026/27', tipo: 'AGUAS', data_inicio: '2026-10-01', data_fim: '2027-03-31' },
  { nome: 'Transição 2027', tipo: 'TRANSICAO', data_inicio: '2027-04-01', data_fim: '2027-05-31' },
  { nome: 'Seca 2027', tipo: 'SECA', data_inicio: '2027-06-01', data_fim: '2027-09-30' },
];

export const CURVAS = [
  { chave: 'recria', nome: 'Nelore a pasto — recria e engorda', gmd: [0.75, 0.75, 0.7, 0.55, 0.35, 0.2, 0.15, 0.15, 0.3, 0.55, 0.7, 0.75] },
  { chave: 'cria', nome: 'Cria — matrizes e bezerros', gmd: [0.6, 0.6, 0.55, 0.45, 0.3, 0.2, 0.15, 0.15, 0.25, 0.45, 0.6, 0.65] },
];

const FAIXA = { f08: [0, 8], f1324: [13, 24], f2536: [25, 36], f36: [37, null] };
export const CATEGORIAS_MANEJO = [
  { chave: 'bezerro', nome: 'BEZERRO 0 A 8 MESES', sexo: 'Macho', faixa: FAIXA.f08, curva: 'cria', objetivo: 230, oficial: 'Bezerro 0 a 12 meses' },
  { chave: 'bezerra', nome: 'BEZERRA 0 A 8 MESES', sexo: 'Fêmea', faixa: FAIXA.f08, curva: 'cria', objetivo: 210, oficial: 'Bezerra 0 a 12 meses' },
  { chave: 'garrote', nome: 'GARROTE 13 A 24 MESES', sexo: 'Macho', faixa: FAIXA.f1324, curva: 'recria', objetivo: 380, oficial: 'Garrote 13 a 24 meses' },
  { chave: 'novilha', nome: 'NOVILHA 13 A 24 MESES', sexo: 'Fêmea', faixa: FAIXA.f1324, curva: 'cria', objetivo: 340, oficial: 'Novilha 13 a 24 meses' },
  { chave: 'boi', nome: 'BOI 25 A 36 MESES', sexo: 'Macho', faixa: FAIXA.f2536, curva: 'recria', objetivo: 540, oficial: 'Boi 25 a 36 meses' },
  { chave: 'vaca2536', nome: 'VACA 25 A 36 MESES', sexo: 'Fêmea', faixa: FAIXA.f2536, curva: 'cria', objetivo: 430, oficial: 'Vaca 25 a 36 meses' },
  { chave: 'vaca36', nome: 'VACA + 36 MESES', sexo: 'Fêmea', faixa: FAIXA.f36, curva: 'cria', objetivo: 480, oficial: 'Vaca + 36 meses' },
  { chave: 'touro', nome: 'TOURO + 36 MESES', sexo: 'Macho', faixa: FAIXA.f36, curva: 'cria', objetivo: 850, oficial: 'Touro + 36 meses' },
];

export const FORNECEDORES_REBANHO = {
  valeverde: { nome: 'Agropecuária Vale do Rio Verde', cidade: 'Cáceres', estado: 'MT' },
  boavista: { nome: 'Fazenda Boa Vista (vendedor)', cidade: 'Poconé', estado: 'MT' },
  santaluzia: { nome: 'Agropecuária Santa Luzia', cidade: 'Barão de Melgaço', estado: 'MT' },
};

/** Entradas de animais (Saldo inicial / Compra). `cat` = chave de CATEGORIAS_MANEJO. */
export const ENTRADAS = [
  { chave: 'matrizes-a', d: -220, tipo: 'Saldo inicial', area: 'boavista', ident: ['MATRIZES A', 'MA', '#db2777'], linhas: [{ cat: 'vaca36', cab: 110, peso: 462, raca: 'Nelore' }] },
  { chave: 'matrizes-b', d: -220, tipo: 'Saldo inicial', area: 'lagoa', ident: ['MATRIZES B', 'MB', '#e11d48'], linhas: [{ cat: 'vaca36', cab: 85, peso: 448, raca: 'Nelore' }] },
  { chave: 'touros', d: -220, tipo: 'Saldo inicial', area: 'sede', ident: ['REPRODUTORES', 'TR', '#334155'], linhas: [{ cat: 'touro', cab: 5, peso: 790, raca: 'Nelore PO' }] },
  { chave: 'novilhas', d: -220, tipo: 'Saldo inicial', area: 'cedro', ident: ['NOVILHAS', 'NV', '#7c3aed'], linhas: [{ cat: 'novilha', cab: 55, peso: 305, raca: 'Nelore' }] },
  { chave: 'desmama', d: -220, tipo: 'Saldo inicial', area: 'lagoa', ident: ['DESMAMA', 'DM', '#ea580c'], linhas: [{ cat: 'bezerro', cab: 38, peso: 165, raca: 'Nelore' }, { cat: 'bezerra', cab: 34, peso: 158, raca: 'Nelore' }] },
  { chave: 'recria1', d: -175, tipo: 'Compra', area: 'novo', ident: ['RECRIA 1', 'R1', '#2563eb'], forn: 'valeverde', gta: 'GTA 0048213', nf: '3321', preco: ['por_arroba', 285], linhas: [{ cat: 'garrote', cab: 70, peso: 288, raca: 'Nelore' }] },
  { chave: 'engorda1', d: -120, tipo: 'Compra', area: 'acude', ident: ['ENGORDA 1', 'E1', '#0891b2'], forn: 'boavista', gta: 'GTA 0051877', nf: '1045', preco: ['por_arroba', 310], linhas: [{ cat: 'boi', cab: 80, peso: 412, raca: 'Nelore x Angus' }] },
  { chave: 'novilhas2', d: -65, tipo: 'Compra', area: 'cedro', ident: ['NOVILHAS 2', 'N2', '#a855f7'], forn: 'santaluzia', gta: 'GTA 0055402', nf: '778', preco: ['por_cabeca', 3650], linhas: [{ cat: 'novilha', cab: 40, peso: 295, raca: 'Nelore' }] },
];

/**
 * Manejos em ordem cronológica (obrigatória: o ledger recalcula o passado).
 * `pos` = chave `entrada@area` de onde está o grupo (resolvido por categoria+área+identificador em tempo de execução).
 */
export const MANEJOS = [
  { chave: 'pes-recria1-a', d: -163, tipo: 'Pesagem', area: 'novo', grupo: 'recria1', peso: 297 },
  { chave: 'transf-matrizes-mat', d: -148, tipo: 'Transferência', de: 'boavista', grupo: 'matrizes-a', cab: 45, para: 'maternidade' },
  { chave: 'nasc-1', d: -103, tipo: 'Nascimento', area: 'maternidade', linhas: [['Macho', 8, 31], ['Fêmea', 7, 30]] },
  { chave: 'morte-1', d: -89, tipo: 'Morte', area: 'novo', cat: 'Garrote 13 a 24 meses', cab: 2, causa: 'Doença' },
  { chave: 'nasc-2', d: -87, tipo: 'Nascimento', area: 'maternidade', linhas: [['Macho', 11, 32], ['Fêmea', 9, 30]] },
  { chave: 'pes-engorda1-a', d: -81, tipo: 'Pesagem', area: 'acude', grupo: 'engorda1', peso: 437 },
  { chave: 'nasc-3', d: -69, tipo: 'Nascimento', area: 'maternidade', linhas: [['Macho', 6, 31], ['Fêmea', 8, 30]] },
  { chave: 'transf-engorda1', d: -61, tipo: 'Transferência', de: 'acude', grupo: 'engorda1', cab: 80, para: 'sede' },
  { chave: 'pes-recria1-b', d: -43, tipo: 'Pesagem', area: 'novo', grupo: 'recria1', peso: 334 },
  { chave: 'mud-novilhas', d: -35, tipo: 'Mudança de Categoria', area: 'cedro', grupo: 'novilhas', cab: 20, de: 'novilha', para: 'vaca2536', peso: 372 },
  { chave: 'pes-engorda1-b', d: -30, tipo: 'Pesagem', area: 'sede', grupo: 'engorda1', peso: 460 },
  { chave: 'nasc-4', d: -26, tipo: 'Nascimento', area: 'maternidade', linhas: [['Macho', 4, 31], ['Fêmea', 3, 29]] },
  { chave: 'morte-2', d: -18, tipo: 'Morte', area: 'maternidade', cat: 'Vaca + 36 meses', cab: 1, causa: 'Acidente' },
  { chave: 'pes-matrizes', d: -14, tipo: 'Pesagem', area: 'boavista', grupo: 'matrizes-a', peso: 468 },
  { chave: 'abate-1', d: -7, tipo: 'Abate', area: 'sede', cat: 'Boi 25 a 36 meses', cab: 30, destino: 'Frigorífico', destino_nome: 'Frigorífico Pantanal Carnes', vivo: 13800, carcaca: 7314 },
  { chave: 'pes-recria1-c', d: -4, tipo: 'Pesagem', area: 'novo', grupo: 'recria1', peso: 351 },
];
