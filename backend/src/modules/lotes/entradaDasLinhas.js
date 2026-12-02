/**
 * Rebanho por pasto × categoria, etapa 3B-2 — o que ENTROU numa entrada de animais vem das LINHAS.
 *
 * As colunas da entrada no cabeçalho (`quantidade_entrada`, `categoria_entrada`, `categoria_manejo_entrada_id/nome`,
 * `peso_entrada_kg`, `idade_media_meses`, `raca_predominante`) saíram do banco: toda entrada antiga ganhou uma linha
 * feita delas na migration. Os mesmos campos continuam no registro lido e na resposta da API, agora calculados das
 * linhas (soma das cabeças; categoria, sexo e categoria de manejo da primeira linha; peso médio ponderado).
 *
 * Etapa 3C: o cabeçalho também não guarda mais o saldo nem o nome. O registro lido traz o `rotulo` calculado
 * (`rotuloDaEntrada`: tipo · fornecedor ou cidade/UF · data) e, para quem lia o nome gravado (o nome da tarefa, a busca
 * de vínculo legado por nome), o mesmo rótulo em `nome` — só na leitura, nunca gravado nem devolvido pela API.
 *
 * Funções puras.
 */

import { rotuloDaEntrada } from './compraDaEntrada.js';

const numero = (v) => (v === null || v === undefined ? null : Number(v));

/**
 * Peso médio de entrada das linhas: com uma linha, o dela; com várias, o ponderado pelas cabeças (vazio se alguma
 * linha não tem peso).
 * @param {Array<Record<string, any>>} linhas
 */
const pesoDasLinhas = (linhas) => {
  if (!linhas.length) return null;
  if (linhas.length === 1) return numero(linhas[0].peso_medio_kg);
  if (linhas.some((l) => l.peso_medio_kg === null || l.peso_medio_kg === undefined)) return null;
  const total = linhas.reduce((t, l) => t + Number(l.cabecas), 0);
  if (!(total > 0)) return null;
  const peso = linhas.reduce((t, l) => t + Number(l.peso_medio_kg) * Number(l.cabecas), 0) / total;
  return Math.round(peso * 10000) / 10000;
};

/**
 * O resumo da entrada a partir das linhas (na ordem gravada). Sem linha (entrada sem cabeças): zero e vazios.
 * Categoria vazia de uma entrada antiga sem categoria volta como null.
 * @param {Array<Record<string, any>>|null|undefined} linhas
 */
export const resumoDasLinhas = (linhas) => {
  const ls = Array.isArray(linhas) ? [...linhas].sort((a, b) => Number(a.ordem ?? 0) - Number(b.ordem ?? 0)) : [];
  const [p] = ls;
  return {
    quantidade_entrada: ls.reduce((t, l) => t + Number(l.cabecas ?? 0), 0),
    categoria_entrada: p?.categoria || null,
    categoria_manejo_entrada_id: p?.categoria_manejo_id ?? null,
    categoria_manejo_entrada_nome: p?.categoria_manejo_nome ?? null,
    peso_entrada_kg: pesoDasLinhas(ls),
  };
};

/**
 * O registro da entrada com os campos da entrada calculados das linhas (`registro.linhas`, lidas junto).
 * @template T
 * @param {T} registro
 * @returns {T & ReturnType<typeof resumoDasLinhas> & { rotulo: string, nome: string }}
 */
export const comEntradaDasLinhas = (registro) => {
  if (!registro || typeof registro !== 'object') return /** @type {any} */ (registro);
  const rotulo = rotuloDaEntrada(/** @type {any} */ (registro));
  return { ...registro, ...resumoDasLinhas(/** @type {any} */ (registro).linhas), rotulo, nome: rotulo };
};

/**
 * Etapa 3C: o rótulo de uma ORIGEM (entrada ou nascimento) lida junto das partidas, no lugar do nome que era
 * gravado — a mesma conta da leitura dos grupos (`origensPorPosicao`): a origem NASCIMENTO aparece como "Nascimento".
 * @param {{ motivo_entrada?: string|null, fornecedor_nome?: string|null, cidade_origem?: string|null,
 *   estado_origem?: string|null, numero_lote?: string|null, data_entrada?: unknown }} l
 * @returns {string|null}
 */
export const rotuloDaOrigem = (l) => (l?.motivo_entrada
  ? rotuloDaEntrada({ ...l, motivo_entrada: l.motivo_entrada === 'NASCIMENTO' ? 'Nascimento' : l.motivo_entrada })
  : null);
