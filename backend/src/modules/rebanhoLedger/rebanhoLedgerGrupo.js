/**
 * Rebanho por pasto × categoria, etapa 3A (D-PROD-400) — a IDENTIDADE do grupo no modelo novo.
 *
 * No modelo `pasto_categoria` a posição é o GRUPO: (área, categoria, sexo, categoria de manejo, identificador). A
 * origem sai da chave e passa a viver em cada partida (`PartidaRebanho.origem_id`). As posições do modelo novo usam o
 * mesmo UNIQUE de hoje (`cliente_id, empresa_id, area_id, chave_identidade`), com a chave começando por `"pc"` — nunca
 * colide com uma chave antiga (`[origem, categoria, sexo, categoria_manejo_id]`, cujo primeiro item é a origem).
 *
 * Funções puras, salvo `posicaoDoGrupo` (lê/cria a posição dentro da transação do chamador, com a área já travada).
 * Etapa 3B-1 (D-PROD-410): é o ÚNICO modelo. Etapa 3B-2: as posições antigas (chave começando pela origem) saíram do
 * banco, junto com `lote_entrada_id`, `linhagem` e `numero_lote` da posição.
 */

import { MODELO_PASTO_CATEGORIA, comoData, diaDoBanco, fatorConsumoNum, normal, pesoNum } from './rebanhoLedgerNucleo.js';

export { MODELO_PASTO_CATEGORIA };
/** Prefixo da chave do grupo (primeiro item do JSON). */
export const PREFIXO_CHAVE_GRUPO = 'pc';

const aparado = (v) => (typeof v === 'string' ? v.trim() : v === null || v === undefined ? '' : String(v).trim());

/**
 * Identificador normalizado do grupo: a sigla (aparada, em maiúsculas) e, sem sigla, o nome; vazio = sem identificador.
 * @param {{identificador_sigla?: string|null, identificador_nome?: string|null}} [p]
 * @returns {string|null}
 */
export const identificadorNormalizado = (p) => {
  const sigla = aparado(p?.identificador_sigla).toUpperCase();
  if (sigla) return sigla;
  const nome = aparado(p?.identificador_nome).toUpperCase();
  return nome || null;
};

/**
 * Chave do grupo (D-PROD-400 + D-PROD-508):
 *  - Sem lote operacional: `["pc", categoria, sexo, categoria_manejo_id, identificador]` (5 itens — 100% compatível com posições existentes).
 *  - Com lote operacional: `["pc", categoria, sexo, categoria_manejo_id, identificador, lote_operacional_id]` (6 itens — nunca colide com Sem lote nem com outro lote).
 * @param {{categoria?: string|null, sexo?: string|null, categoria_manejo_id?: string|null, identificador_sigla?: string|null, identificador_nome?: string|null, lote_operacional_id?: string|null}} molde
 */
export const chaveDoGrupo = (molde) => {
  const loteId = aparado(molde?.lote_operacional_id) || null;
  const base = [
    PREFIXO_CHAVE_GRUPO,
    normal(molde?.categoria) || null,
    normal(molde?.sexo) || null,
    molde?.categoria_manejo_id ?? null,
    identificadorNormalizado(molde),
  ];
  return JSON.stringify(loteId ? [...base, loteId] : base);
};

/** A chave é de uma posição do modelo novo (grupo)? */
export const ehChaveDoGrupo = (chave) => typeof chave === 'string' && chave.startsWith(`["${PREFIXO_CHAVE_GRUPO}",`);

/** A posição é um grupo do modelo novo? */
export const ehPosicaoDoGrupo = (p) => ehChaveDoGrupo(p?.chave_identidade);

/** Limite da coluna `PosicaoRebanho.nome` (VarChar(255)). */
const NOME_MAX = 255;

/**
 * Nome calculado do grupo: "Pasto · Categoria" e, com identificador, "Pasto · Categoria · Identificador".
 * @param {string|null|undefined} areaNome
 * @param {{categoria?: string|null, identificador_sigla?: string|null, identificador_nome?: string|null}} molde
 */
export const nomeDoGrupo = (areaNome, molde) => {
  const partes = [aparado(areaNome) || 'Pasto', aparado(molde?.categoria) || 'Sem categoria'];
  const ident = identificadorNormalizado(molde);
  if (ident) partes.push(ident);
  const nome = partes.join(' · ');
  return nome.length > NOME_MAX ? nome.slice(0, NOME_MAX) : nome;
};

/**
 * Posição do grupo na área (cria vazia se não existir). Exige a área TRAVADA pelo chamador (ordem área → posição).
 * Grava o nome calculado e, quando há identificador,
 * `identificador_desde` = o dia do fato que criou o grupo. Grupo que já existe com identificador e está vazio (ou sem
 * `identificador_desde`) recebe `identificador_desde` = o dia do fato; com cabeças, a data fica.
 * @param {any} tx
 * @param {string} clienteId
 * @param {string} empresaId
 * @param {string} areaId
 * @param {{categoria?: string|null, sexo?: string|null, categoria_manejo_id?: string|null, categoria_manejo_nome?: string|null,
 *   identificador_nome?: string|null, identificador_sigla?: string|null, identificador_cor?: string|null, lote_operacional_id?: string|null}} molde
 * @param {{areaNome?: string|null, dia?: string|null, identificadorDesde?: Date|string|null}} [opcoes] `areaNome` evita reler a área; `dia` (AAAA-MM-DD) do fato; `identificadorDesde` preserva data original em reatribuição de lote/mudança de categoria
 * @returns {Promise<{posicao: any, criada: boolean}>}
 */
export const posicaoDoGrupo = async (tx, clienteId, empresaId, areaId, molde, { areaNome = null, dia = null, identificadorDesde = null } = {}) => {
  const chave = chaveDoGrupo(molde);
  const loteId = aparado(molde?.lote_operacional_id) || null;
  const diaPreservado = identificadorDesde instanceof Date
    ? diaDoBanco(identificadorDesde)
    : (typeof identificadorDesde === 'string' && identificadorDesde.trim() ? identificadorDesde.trim().slice(0, 10) : null);
  const diaIdentificador = diaPreservado ?? dia;
  const existente = await tx.posicaoRebanho.findUnique({
    where: { cliente_id_empresa_id_area_id_chave_identidade: { cliente_id: clienteId, empresa_id: empresaId, area_id: areaId, chave_identidade: chave } },
  });
  if (existente) {
    // Etapa 4 (decisão de 2026-12-01) + MAIKE-REBANHO-LOTES-01-R1:
    // - grupo vazio (ou sem data) recebe `diaIdentificador` (preservando a data de origem quando vier de reatribuição);
    // - grupo já ocupado com mesmo identificador e `diaPreservado` anterior conserva a data mais antiga (nunca mascara quarentena antiga como recente).
    const ident = identificadorNormalizado(molde);
    const diaExistente = existente.identificador_desde ? diaDoBanco(existente.identificador_desde) : null;
    const reinicia = ident && diaIdentificador && (existente.quantidade_cabecas === 0 || !diaExistente);
    const antecipa = ident && diaPreservado && diaExistente && existente.quantidade_cabecas > 0 && diaPreservado < diaExistente;
    if (!reinicia && !antecipa) return { posicao: existente, criada: false };
    const atualizada = await tx.posicaoRebanho.update({
      where: { cliente_id_id: { cliente_id: clienteId, id: existente.id } },
      data: { identificador_desde: comoData(antecipa ? diaPreservado : diaIdentificador) },
    });
    return { posicao: atualizada, criada: false };
  }
  const nomeArea = areaNome ?? (await tx.areaPastagem.findFirst({ where: { cliente_id: clienteId, empresa_id: empresaId, id: areaId }, select: { nome: true } }))?.nome ?? null;
  const ident = identificadorNormalizado(molde);
  const criada = await tx.posicaoRebanho.create({
    data: {
      cliente_id: clienteId,
      empresa_id: empresaId,
      area_id: areaId,
      lote_operacional_id: loteId,
      chave_identidade: chave,
      nome: nomeDoGrupo(nomeArea, molde),
      categoria: molde.categoria ?? null,
      categoria_manejo_id: molde.categoria_manejo_id ?? null,
      categoria_manejo_nome: molde.categoria_manejo_nome ?? null,
      sexo: molde.sexo ?? null,
      peso_medio_kg: null,
      quantidade_cabecas: 0,
      // O identificador gravado é o normalizado (o mesmo da chave); a cor acompanha.
      identificador_nome: ident ? (aparado(molde.identificador_nome).toUpperCase() || null) : null,
      identificador_sigla: ident ? (aparado(molde.identificador_sigla).toUpperCase() || null) : null,
      identificador_cor: ident ? molde.identificador_cor ?? null : null,
      identificador_desde: ident && diaIdentificador ? comoData(diaIdentificador) : null,
    },
  });
  return { posicao: criada, criada: true };
};

/**
 * Molde do grupo a partir de uma posição de grupo, com sobrescritas (mudança de categoria: categoria nova, mesmo
 * identificador; transferência: o mesmo molde em outra área).
 */
export const moldeDoGrupo = (p, sobrescritas = {}) => ({
  categoria: p.categoria ?? null,
  sexo: p.sexo ?? null,
  categoria_manejo_id: p.categoria_manejo_id ?? null,
  categoria_manejo_nome: p.categoria_manejo_nome ?? null,
  identificador_nome: p.identificador_nome ?? null,
  identificador_sigla: p.identificador_sigla ?? null,
  identificador_cor: p.identificador_cor ?? null,
  lote_operacional_id: p.lote_operacional_id ?? null,
  ...sobrescritas,
});

/**
 * @typedef {{ origem_id: string, cabecas: number, numero_entrada: string|null, tipo: string|null, data_entrada: string|null, rotulo: string|null, sistema_produtivo?: string|null }} OrigemPublica
 */

/**
 * Forma pública de uma posição do grupo — os mesmos campos de `comoPosicaoPublica` (o mapa e os formulários leem
 * sem adaptação), com `lote_entrada_id`, `origem`, `numero_lote` nulos e `linhagem` vazia (só o contrato de sempre: a
 * posição não tem mais essas colunas), mais `origens[]`,
 * `data_entrada` (início da ocupação contínua) e `sistema_produtivo` (da origem com mais cabeças), que a leitura
 * calcula e passa em `extras`. Cada item leva `modelo: 'pasto_categoria'` e `identificador_desde` (AAAA-MM-DD ou null).
 * D-PROD-438: e `fator_consumo` (4 casas, ou null = 1,00 e "ainda não aprendeu") com `fator_consumo_aprendido`.
 * @param {any} p
 * @param {{areaNome?: string|null, loteNome?: string|null, origens?: OrigemPublica[], data_entrada?: string|null, sistema_produtivo?: string|null}} [extras]
 */
export const comoPosicaoPublicaGrupo = (p, { areaNome = null, loteNome = null, origens = [], data_entrada = null, sistema_produtivo = null } = {}) => ({
  id: p.id,
  // Em cada item: o app guarda os itens soltos e perde a marca do topo da resposta.
  modelo: MODELO_PASTO_CATEGORIA,
  posicao_id: p.id,
  __posicao: true,
  empresa_id: p.empresa_id,
  lote_entrada_id: null,
  lote_operacional_id: p.lote_operacional_id ?? null,
  lote_operacional_nome: p.lote_operacional_id ? (loteNome ?? p.loteOperacional?.nome ?? null) : null,
  origem: null,
  linhagem: [],
  nome: p.nome,
  numero_lote: null,
  quantidade_cabecas: p.quantidade_cabecas,
  area_atual_id: p.area_id,
  area_atual_nome: areaNome ?? p.area?.nome ?? null,
  categoria: p.categoria ?? null,
  categoria_manejo_id: p.categoria_manejo_id ?? null,
  categoria_manejo_nome: p.categoria_manejo_nome ?? null,
  sexo: p.sexo ?? null,
  peso_medio_kg: pesoNum(p.peso_medio_kg),
  status: p.quantidade_cabecas > 0 ? 'Ativo' : 'Inativo',
  identificador_nome: p.identificador_nome ?? null,
  identificador_sigla: p.identificador_sigla ?? null,
  identificador_cor: p.identificador_cor ?? null,
  identificador_desde: p.identificador_desde ? diaDoBanco(p.identificador_desde) : null,
  fator_consumo: fatorConsumoNum(p.fator_consumo),
  fator_consumo_aprendido: p.fator_consumo !== null && p.fator_consumo !== undefined,
  sistema_produtivo,
  data_entrada,
  origens,
  updated_date: p.updatedAt,
  created_date: p.createdAt,
});
